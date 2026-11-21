import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@clerk/clerk-expo';
import { LinearGradient } from 'expo-linear-gradient';
import * as Linking from 'expo-linking';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { U, units } from '@/lib/brand';
import { Pop, PressScale, stagger } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { ChoiceIcon, ChoiceRow, HeaderBack, StepBar, StepQuestion, useStepBack } from '@/components/StepFlow';
import { EarningsFlow } from '@/components/EarningsFlow';
import { Button, Coin, glassShadow, Row, Screen, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { reconcilePayments, startCoinCheckout } from '@/lib/api';
import { showResellers } from '@/lib/env';
import { useStoreBilling } from '@/lib/storeBilling';
import { errorDetail, friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useProfile } from '@/lib/profile';
import { fonts, useTheme } from '@/lib/theme';
import { formatMoney, type CoinPackage } from '@/lib/types';

type Tx = { id: number; delta: number; kind: string; created_at: string };

// History is purchases only (and their refunds/chargebacks): it never lists the gifts you sent.
// Everything that moved diamonds: purchases, gifts sent, frames, refunds and adjustments.
const KIND_LABEL: Record<string, string> = {
  purchase: `${U.Spend} purchased`, refund: 'Refund reversal', chargeback: 'Chargeback reversal',
  gift_sent: 'Gift sent', frame_purchase: 'Profile frame', adjustment: 'Adjustment by support',
  reseller: `${U.Spend} from an official reseller`, agency: `${U.Spend} from an agency`, promotion: 'Live promotion',
};

type PayKey = 'card' | 'jazzcash' | 'easypaisa';
const PAY_KEYS: PayKey[] = ['card', 'jazzcash', 'easypaisa'];
const DIAMOND_STEPS = ['Amount', 'Pay with', 'Done'] as const;

export default function WalletScreen() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const track = useAnalytics();
  const offline = useOffline();
  const [buying, setBuying] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // Wallet design A (13 Nov): pay chips under the packs. JazzCash and Easypaisa go through an official reseller.
  const [payWith, setPayWith] = useState<PayKey>('card');
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'diamonds' | 'earnings'>(tabParam === 'earnings' ? 'earnings' : 'diamonds');
  const [dStep, setDStep] = useState(0);
  const [eStep, setEStep] = useState(0);
  const { host } = useProfile();
  // After checkout the coins arrive from the payment webhook; show that we're waiting rather than an unchanged balance.
  const [awaiting, setAwaiting] = useState<number | null>(null);
  // Set when Stripe sends the web app back here (?status=success|cancelled).
  const { status: returnStatus } = useLocalSearchParams<{ status?: string }>();

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [wallet, packages, txs, region, earned] = await Promise.all([
      supabase.from('wallets').select('coin_balance,frozen').eq('user_id', userId!).maybeSingle(),
      supabase.from('coin_packages').select('id,name,coins,price_minor,currency,region,store_product_id').eq('active', true).order('sort'),
      supabase.from('coin_transactions').select('id,delta,kind,created_at').eq('user_id', userId!).order('created_at', { ascending: false }).limit(100),
      // Prices follow the country the account was created in (locked); never show other countries'.
      supabase.rpc('my_region'),
      // Only people who have earned something see the Earnings tab (hosts always do).
      supabase.from('creator_earnings').select('lifetime').eq('host_id', userId!).maybeSingle(),
    ]);
    if (packages.error) throw packages.error;
    // A failed balance load must show an error, not a 0 balance.
    if (wallet.error) throw wallet.error;
    if (txs.error) throw txs.error;
    // Never guess a region when it can't be read: other countries' prices fail at checkout. The
    // balance and history still show; the prices say they couldn't load.
    const pricesFailed = !!region.error;
    const myRegion = (region.data as { code?: string } | null)?.code ?? 'GLOBAL';
    const mine = pricesFailed ? [] : (packages.data as (CoinPackage & { region: string })[]).filter((p) => p.region === myRegion);
    return { wallet: wallet.data ?? { coin_balance: 0, frozen: false }, packages: mine as CoinPackage[], pricesFailed, txs: (txs.data ?? []) as Tx[], hasEarnings: Number((earned.data as { lifetime?: number } | null)?.lifetime ?? 0) > 0 };
  }, [userId], 'wallet');
  // Coins are credited by the Stripe webhook; the balance updates live.
  useRealtime('wallets', `user_id=eq.${userId}`, () => reload());
  // If the webhook is late or missed, the server checks this buyer's open payments with Stripe
  // directly (on open and after returning from checkout), so a paid purchase is never left uncredited.
  /** Asks the server to check this buyer's open payments with Stripe; true once nothing is pending. */
  const checkPayments = useCallback(async () => {
    try {
      const r = await reconcilePayments(supabase);
      if (r.credited || r.failed) reload();
      return r.pending === 0;
    } catch {
      return false; // best effort: the webhook remains the main path
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useFocusEffect(
    useCallback(() => {
      void checkPayments();
      // returnStatus: check again when Stripe sends the web app back here.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [checkPayments, returnStatus]),
  );

  // Inside the Android/iPhone app, diamonds are sold through Google Play / the App Store (store
  // rules); the server checks each purchase with the store before crediting. The web uses Stripe.
  const showError = (e: unknown) => {
    const detail = errorDetail(e);
    Alert.alert('Purchase not completed', detail ? `${friendlyError(e)}\n\n${detail}` : friendlyError(e));
  };
  const store = useStoreBilling({
    supabase,
    userId,
    productIds: (data?.packages ?? []).map((p) => p.store_product_id).filter((id): id is string => !!id),
    onCredited: () => { track('coin_store_purchase_credited', {}); reload(); setDStep((n) => (n === 2 ? 3 : n)); },
    onError: showError,
  });
  const storePkg = (p: CoinPackage) => (store.available && p.store_product_id && store.prices[p.store_product_id] ? p.store_product_id : null);
  const priceLabel = (p: CoinPackage) => { const id = storePkg(p); return id ? store.prices[id] : formatMoney(p.price_minor, p.currency); };

  const buy = async (pkg: CoinPackage) => {
    const productId = storePkg(pkg);
    if (productId) {
      track('coin_store_purchase_started', { package_id: pkg.id });
      setAwaiting(data?.wallet.coin_balance ?? 0);
      await store.buy(productId);
      return;
    }
    setBuying(pkg.id);
    track('coin_checkout_started', { package_id: pkg.id });
    try {
      const returnTo = Linking.createURL('/checkout-return');
      const { url } = await startCoinCheckout(supabase, pkg.id, returnTo);
      if (Platform.OS === 'web') window.location.assign(url);
      else {
        const result = await WebBrowser.openAuthSessionAsync(url, returnTo);
        const paid = result.type === 'success' && result.url.includes('status=success');
        if (paid) { setAwaiting(data?.wallet.coin_balance ?? 0); setDStep(3); }
        // The phone returns to this same (still focused) screen, so check with Stripe now, and a few
        // more times after a payment, instead of waiting for the next visit. Closing the checkout
        // page early can still mean it was paid, so that is checked once too.
        void (async () => {
          for (const wait of paid ? [0, 3000, 7000, 15000, 30000] : [0]) {
            if (wait) await new Promise((r) => setTimeout(r, wait));
            if (await checkPayments()) return;
          }
        })();
      }
      reload();
    } catch (e) {
      showError(e);
    } finally {
      setBuying(null);
    }
  };

  const back = useCallback(() => {
    if (tab === 'earnings') setEStep((n) => Math.max(0, n - 1));
    else setDStep((n) => (n === 3 ? 0 : Math.max(0, n - 1)));
  }, [tab]);
  const step = tab === 'earnings' ? eStep : dStep;
  useStepBack(step, back);
  const showEarnings = !!(host || data?.hasEarnings);
  const payLabel = (k: PayKey) => (k === 'card' ? (store.available ? (Platform.OS === 'ios' ? 'App Store' : 'Google Play') : 'Debit or credit card') : k === 'jazzcash' ? 'JazzCash' : 'Easypaisa');

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{
        title: step === 0 ? 'Wallet' : tab === 'earnings' ? 'Withdraw' : `Buy ${U.spend}`,
        headerLeft: step > 0 && !(tab === 'diamonds' && dStep === 3) ? () => <HeaderBack onPress={back} /> : undefined,
        headerRight: () => step > 0 ? <Text variant="caption" muted style={{ fontFamily: fonts.bold }}>Step {step} of 3</Text> : tab === 'earnings' ? (
          <Pressable onPress={() => router.push('/withdrawal-records')} accessibilityRole="button" accessibilityLabel="Withdrawal records" hitSlop={10}>
            <Text variant="label">Record</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" accessibilityLabel="History" hitSlop={10}>
            <Text variant="label">History</Text>
          </Pressable>
        ),
      }} />
      {/* Wallet design W1 (owner, 21 Nov 2026): Diamonds / Earnings tabs; buying and withdrawing go step by step. */}
      {step === 0 && showEarnings && (
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: 20, backgroundColor: c.border, maxWidth: 608, width: '100%', alignSelf: 'center' }}>
          {(['diamonds', 'earnings'] as const).map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 16, backgroundColor: tab === t ? c.surface : 'transparent' }}>
              <Text style={{ fontFamily: tab === t ? fonts.bold : fonts.medium }} color={tab === t ? c.text : c.textMuted}>{t === 'diamonds' ? U.Spend : U.Earn}</Text>
            </Pressable>
          ))}
        </View>
        </View>
      )}
      {tab === 'earnings' && showEarnings ? (
        <EarningsFlow embedded step={eStep} onStep={setEStep} />
      ) : (
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (() => {
          // The middle pack is selected first.
          const popularId = data.packages.length >= 3 ? data.packages[2].id : null;
          const pick = data.packages.find((p) => p.id === selected) ?? data.packages.find((p) => p.id === popularId) ?? data.packages[1] ?? data.packages[0];
          const added = awaiting !== null && data.wallet.coin_balance > awaiting;
          return (
            <>
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center', flexGrow: 1, paddingBottom: 32 }}>
              {dStep > 0 && <StepBar step={dStep - 1} labels={DIAMOND_STEPS} />}

              {dStep === 0 && (
                <>
                  <View style={{ padding: 18, borderRadius: 24, overflow: 'hidden', gap: 8 }}>
                    <LinearGradient colors={['#1D4ED8', '#0EA5E9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                    <Row gap={6}><Coin size={18} /><Text color="#FFFFFF" style={{ fontFamily: fonts.bold }}>My {U.spend}</Text></Row>
                    <Text color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40 }} accessibilityLiveRegion="polite">{data.wallet.coin_balance.toLocaleString()}</Text>
                    <Text variant="caption" color="#E0F2FE">{data.wallet.frozen ? 'On hold while a payment dispute is reviewed' : 'Use them to send gifts'}</Text>
                    <PressScale onPress={() => setDStep(1)} disabled={data.pricesFailed || data.packages.length === 0} accessibilityRole="button"
                      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 18, backgroundColor: '#FFFFFF', opacity: data.pricesFailed || data.packages.length === 0 ? 0.6 : 1 }}>
                      <Text color="#0F172A" style={{ fontFamily: fonts.bold }}>Buy {U.spend}</Text>
                      <Ionicons name="chevron-forward" size={14} color="#0F172A" />
                    </PressScale>
                  </View>
                  {data.pricesFailed ? (
                    <Row gap={10} style={{ padding: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
                      <Text variant="bodySmall" muted style={{ flex: 1 }}>Couldn&apos;t load prices for your country.</Text>
                      <Button title="Try again" variant="secondary" onPress={reload} style={{ minHeight: 40, paddingHorizontal: 16 }} />
                    </Row>
                  ) : data.packages.length === 0 ? (
                    <View style={{ padding: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
                      <Text variant="bodySmall" muted>{U.Spend} aren&apos;t on sale in your country yet. We&apos;ll add your country soon.</Text>
                    </View>
                  ) : null}
                  {returnStatus === 'success' && <Text variant="label" accessibilityRole="alert">Payment received — your {U.spend} appear here as soon as it&apos;s confirmed. Don&apos;t pay again.</Text>}
                  {returnStatus === 'cancelled' && <Text variant="caption" muted accessibilityRole="alert">Checkout cancelled — you weren&apos;t charged.</Text>}
                  {store.pending && <Text variant="caption" muted accessibilityRole="alert">Your store payment is still processing. {U.Spend} are added as soon as it completes. Don&apos;t pay again.</Text>}
                  <View style={{ padding: 16, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 10 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text variant="h3">Recent</Text>
                      {data.txs.length > 0 && <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" hitSlop={8}><Text color={c.primary} style={{ fontFamily: fonts.bold }}>See all</Text></Pressable>}
                    </Row>
                    {data.txs.length === 0 ? <Text muted>Nothing yet. Purchases and gifts you send show here.</Text> : data.txs.slice(0, 4).map((t) => (
                      <Row key={t.id} style={{ justifyContent: 'space-between' }}>
                        <Text style={{ flexShrink: 1 }} numberOfLines={1}>{t.kind === 'purchase' ? `Bought ${units(t.delta)}` : KIND_LABEL[t.kind] ?? t.kind}</Text>
                        <Text variant="label" color={t.delta > 0 ? c.success : c.text}>{t.delta > 0 ? '+' : ''}{t.delta.toLocaleString()}</Text>
                      </Row>
                    ))}
                  </View>
                </>
              )}

              {dStep === 1 && (
                <>
                  <StepQuestion title={`How many ${U.spend}?`} sub={pick ? `Prices in ${pick.currency === 'PKR' ? 'Pakistani rupees' : pick.currency}` : undefined} />
                  <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
                    {data.packages.map((p, i) => (
                      <Pop key={p.id} delay={stagger(i, 40)} from={0.95}>
                        <ChoiceRow selected={pick?.id === p.id} onPress={() => setSelected(p.id)} icon={<Coin size={26} />}
                          title={`${p.coins.toLocaleString()} ${U.spend}`} sub={p.id === popularId ? 'Popular' : undefined}
                          right={<Text style={{ fontFamily: fonts.bold }}>{priceLabel(p)}</Text>} />
                      </Pop>
                    ))}
                  </View>
                  <View style={{ flex: 1 }} />
                  {pick && <Button title={`Next · ${priceLabel(pick)}`} onPress={() => setDStep(2)} />}
                </>
              )}

              {dStep === 2 && pick && (
                <>
                  <StepQuestion title="How do you want to pay?" sub={`${units(pick.coins)} · ${priceLabel(pick)}`} />
                  <View accessibilityRole="radiogroup" accessibilityLabel="Pay with" style={{ gap: 10 }}>
                    {PAY_KEYS.filter((k) => k === 'card' || showResellers).map((k) => (
                      <ChoiceRow key={k} selected={payWith === k} onPress={() => setPayWith(k)} title={payLabel(k)}
                        icon={<ChoiceIcon name={k === 'card' ? (store.available ? 'logo-google-playstore' : 'card') : 'phone-portrait'} color={k === 'card' ? '#2563EB' : k === 'jazzcash' ? '#DC2626' : '#16A34A'} />}
                        sub={k === 'card' ? (store.available ? 'Charged to your store account' : 'Visa, Mastercard · secure checkout by Stripe') : 'Through an official reseller on WhatsApp, 30% off'} />
                    ))}
                  </View>
                  <Text variant="caption" faint>{U.Spend} are added only after the payment is confirmed.</Text>
                  <View style={{ flex: 1 }} />
                  {payWith !== 'card' ? (
                    <Button title={`Pay with ${payLabel(payWith)}`} onPress={() => router.push('/resellers')} />
                  ) : (
                    <Button
                      title={buying ? 'Opening checkout…' : store.busy ? 'Confirming…' : `Pay ${priceLabel(pick)}`}
                      accessibilityLabel={`Buy ${units(pick.coins)} for ${priceLabel(pick)}`}
                      loading={buying !== null || store.busy !== null}
                      disabled={offline}
                      onPress={() => buy(pick)}
                    />
                  )}
                </>
              )}

              {dStep === 3 && (
                <>
                  <View style={{ alignItems: 'center', gap: 12, paddingTop: 48 }}>
                    {added ? <Ionicons name="checkmark-circle" size={88} color={c.primary} /> : <ActivityIndicator size="large" color={c.primary} />}
                    <Text accessibilityRole="alert" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, textAlign: 'center' }}>{added ? `${U.Spend} added!` : 'Waiting for payment confirmation'}</Text>
                    {added && awaiting !== null ? (
                      <>
                        <Row gap={6}><Coin size={22} /><Text style={{ fontFamily: fonts.bold, fontSize: 24 }}>+{(data.wallet.coin_balance - awaiting).toLocaleString()}</Text></Row>
                        <Text muted>New balance {units(data.wallet.coin_balance)}</Text>
                      </>
                    ) : (
                      <Text muted style={{ textAlign: 'center' }}>{U.Spend} are added as soon as the payment provider confirms. Don&apos;t pay again.</Text>
                    )}
                  </View>
                  <View style={{ flex: 1 }} />
                  <Button title={added ? 'Send a gift' : 'Back to wallet'} variant={added ? 'primary' : 'secondary'} onPress={() => { setDStep(0); setAwaiting(null); if (added) router.push('/'); }} />
                </>
              )}
            </ScrollView>
            <Sheet visible={historyOpen} onClose={() => setHistoryOpen(false)} title={`${U.SpendOne} history`}>
              <View style={{ gap: 4, flexShrink: 1 }}>
                <ScrollView style={{ flexShrink: 1 }}>
                {(() => {
                  const txs = data.txs;
                  return txs.length === 0 ? <Text muted style={{ paddingVertical: 12 }}>Nothing yet. Purchases and gifts you send show here.</Text> : txs.map((t) => {
                  const credit = t.delta > 0;
                  return (
                    <Row key={t.id} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.divider }}>
                      <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: c.violetSurface }}>
                        <Coin size={18} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontWeight: '500', fontSize: 14 }}>{t.kind === 'purchase' ? `Bought ${units(t.delta)}` : KIND_LABEL[t.kind] ?? t.kind}</Text>
                        <Text variant="caption" faint>{new Date(t.created_at).toLocaleString()}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Text variant="label" color={credit ? c.success : c.text}>{credit ? '+' : ''}{t.delta.toLocaleString()}</Text>
                        <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: t.kind === 'refund' || t.kind === 'chargeback' ? c.violetSurface : c.surface }}>
                          <Text variant="caption" style={{ fontSize: 11, fontWeight: '700' }} color={t.kind === 'refund' || t.kind === 'chargeback' ? c.violetText : c.success}>
                            {t.kind === 'refund' || t.kind === 'chargeback' ? 'Refunded' : 'Completed'}
                          </Text>
                        </View>
                      </View>
                    </Row>
                  );
                });
                })()}
                </ScrollView>
              </View>
            </Sheet>
            </>
          );
        })()}
      </StateView>
      )}
    </Screen>
  );
}
