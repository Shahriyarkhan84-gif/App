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
import { HeaderBack, useStepBack } from '@/components/StepFlow';
import { EarningsFlow } from '@/components/EarningsFlow';
import { Button, Coin, Row, Screen, Sheet, Text } from '@/components/ui';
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

/** "30% OFF with official resellers", or without a number when no reseller gives a discount. */
const resellerOffer = (pct: number) => (pct > 0 ? `${pct}% OFF with official resellers` : 'Pay with official resellers');

type Tx = { id: number; delta: number; kind: string; created_at: string };

// History is purchases only (and their refunds/chargebacks): it never lists the gifts you sent.
// Everything that moved diamonds: purchases, gifts sent, frames, refunds and adjustments.
const KIND_LABEL: Record<string, string> = {
  purchase: `${U.Spend} purchased`, refund: 'Refund reversal', chargeback: 'Chargeback reversal',
  gift_sent: 'Gift sent', frame_purchase: 'Profile frame', adjustment: 'Adjustment by support',
  reseller: `${U.Spend} from an official reseller`, agency: `${U.Spend} from an agency`, promotion: 'Live promotion',
};


export default function WalletScreen() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const track = useAnalytics();
  const offline = useOffline();
  const [buying, setBuying] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'diamonds' | 'earnings'>(tabParam === 'earnings' ? 'earnings' : 'diamonds');
  const [dStep, setDStep] = useState(0);
  const [storeBuy, setStoreBuy] = useState(false);
  const [eStep, setEStep] = useState(0);
  const { host } = useProfile();
  // After checkout the coins arrive from the payment webhook; show that we're waiting rather than an unchanged balance.
  const [awaiting, setAwaiting] = useState<number | null>(null);
  // Set when starting checkout itself failed (network/rate-limit/invalid package) — shows the
  // explicit "Payment failed" / "Try again" state instead of silently returning to the picker.
  const [buyError, setBuyError] = useState<string | null>(null);
  // Set when Stripe sends the web app back here (?status=success|cancelled).
  const { status: returnStatus } = useLocalSearchParams<{ status?: string }>();

  const { data, error, loading, reload, loadedAt } = useFocusedAsync(async () => {
    const [wallet, packages, txs, region, earned, resellers] = await Promise.all([
      supabase.from('wallets').select('coin_balance,frozen').eq('user_id', userId!).maybeSingle(),
      supabase.from('coin_packages').select('id,name,coins,price_minor,currency,region,store_product_id').eq('active', true).order('sort'),
      supabase.from('coin_transactions').select('id,delta,kind,created_at').eq('user_id', userId!).order('created_at', { ascending: false }).limit(100),
      // Prices follow the country the account was created in (locked); never show other countries'.
      supabase.rpc('my_region'),
      // Only people who have earned something see the Earnings tab (hosts always do).
      supabase.from('creator_earnings').select('lifetime').eq('host_id', userId!).maybeSingle(),
      // The JazzCash & Easypaisa banner shows the best real reseller discount, and only when a reseller is listed.
      showResellers ? supabase.rpc('list_resellers') : Promise.resolve({ data: [], error: null }),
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
    return { wallet: wallet.data ?? { coin_balance: 0, frozen: false }, packages: mine as CoinPackage[], pricesFailed, txs: (txs.data ?? []) as Tx[], hasEarnings: Number((earned.data as { lifetime?: number } | null)?.lifetime ?? 0) > 0,
      resellerCount: resellers.error ? 0 : ((resellers.data ?? []) as unknown[]).length,
      resellerDiscount: resellers.error ? 0 : Math.max(0, ...((resellers.data ?? []) as { discount_pct: number }[]).map((r) => Number(r.discount_pct) || 0)) };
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
  const tryAgain = () => { setDStep(0); setBuyError(null); setAwaiting(null); };
  const store = useStoreBilling({
    supabase,
    userId,
    productIds: (data?.packages ?? []).map((p) => p.store_product_id).filter((id): id is string => !!id),
    // Show "Diamonds added!" only for a purchase started here (older ones credited on open just update the balance).
    onCredited: () => { track('coin_store_purchase_credited', {}); reload(); if (storeBuy) { setStoreBuy(false); setDStep(3); } },
    onError: showError,
  });
  const storePkg = (p: CoinPackage) => (store.available && p.store_product_id && store.prices[p.store_product_id] ? p.store_product_id : null);
  const priceLabel = (p: CoinPackage) => { const id = storePkg(p); return id ? store.prices[id] : formatMoney(p.price_minor, p.currency); };

  // Apple 3.1.1: the iPhone app sells through the App Store only, never through Stripe.
  const appStoreOnly = Platform.OS === 'ios';

  const buy = async (pkg: CoinPackage) => {
    const productId = storePkg(pkg);
    if (appStoreOnly && !productId) return;
    if (productId) {
      track('coin_store_purchase_started', { package_id: pkg.id });
      setAwaiting(data?.wallet.coin_balance ?? 0);
      setStoreBuy(true);
      await store.buy(productId);
      return;
    }
    setBuying(pkg.id);
    setBuyError(null);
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
      // Checkout never started (network/rate-limit/invalid package) — no charge was made, so this
      // is the explicit "Payment failed" state, not just a toast the user might miss.
      setBuyError(friendlyError(e));
      setDStep(3);
    } finally {
      setBuying(null);
    }
  };

  const back = useCallback(() => {
    if (tab === 'earnings') setEStep((n) => Math.max(0, n - 1));
    else { setDStep(0); setBuyError(null); }
  }, [tab]);
  const step = tab === 'earnings' ? eStep : dStep;
  useStepBack(tab === 'earnings' ? eStep : 0, back);
  const showEarnings = !!(host || data?.hasEarnings);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{
        title: step === 0 ? 'Wallet' : tab === 'earnings' ? 'Withdraw' : `Buy ${U.spend}`,
        headerLeft: tab === 'earnings' && eStep > 0 ? () => <HeaderBack onPress={back} /> : undefined,
        headerRight: () => tab === 'diamonds' && dStep === 3 ? null : step > 0 ? <Text variant="caption" muted style={{ fontFamily: fonts.bold }}>Step {step} of 3</Text> : tab === 'earnings' ? (
          <Pressable onPress={() => router.push('/withdrawal-records')} accessibilityRole="button" accessibilityLabel="Withdrawal records" hitSlop={10}>
            <Text variant="label">Record</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" accessibilityLabel="History" hitSlop={10}>
            <Ionicons name="receipt-outline" size={22} color={c.text} />
          </Pressable>
        ),
      }} />
      {/* Wallet (owner, 21 Nov 2026): underlined Diamonds / Beans tabs (X3); withdrawing goes step by step (W1). */}
      {step === 0 && showEarnings && (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', paddingTop: 10, paddingHorizontal: 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          {(['diamonds', 'earnings'] as const).map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 6 }}>
              <Text style={{ fontFamily: tab === t ? fonts.display : fonts.medium, fontSize: 17 }} color={tab === t ? c.text : c.textMuted}>{t === 'diamonds' ? U.Spend : U.Earn}</Text>
              <View style={{ width: 18, height: 4, borderRadius: 2, backgroundColor: tab === t ? c.text : 'transparent' }} />
            </Pressable>
          ))}
        </View>
      )}
      {tab === 'earnings' && showEarnings ? (
        <EarningsFlow embedded step={eStep} onStep={setEStep} />
      ) : (
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, loadedAt })}>
        {data && (() => {
          const packs = appStoreOnly ? data.packages.filter((p) => storePkg(p)) : data.packages;
          // The middle pack is selected first.
          const popularId = packs.length >= 3 ? packs[2].id : null;
          const pick = packs.find((p) => p.id === selected) ?? packs.find((p) => p.id === popularId) ?? packs[1] ?? packs[0];
          const added = awaiting !== null && data.wallet.coin_balance > awaiting;
          // "Best value": the pack with the lowest price per diamond (only when it isn't already "Popular").
          const bestId = packs.length >= 3 ? [...packs].sort((x, y) => x.price_minor / x.coins - y.price_minor / y.coins)[0].id : null;
          return (
            <>
            {dStep === 3 ? (
              <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center', flexGrow: 1, paddingBottom: 32 }}>
                <View style={{ alignItems: 'center', gap: 12, paddingTop: 48 }}>
                  {buyError ? <Ionicons name="close-circle" size={88} color={c.danger} />
                    : added ? <Ionicons name="checkmark-circle" size={88} color={c.primary} />
                    : <ActivityIndicator size="large" color={c.primary} />}
                  <Text accessibilityRole="alert" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, textAlign: 'center' }}>
                    {buyError ? 'Payment failed' : added ? `${U.Spend} added!` : 'Waiting for payment confirmation'}
                  </Text>
                  {buyError ? (
                    <Text muted style={{ textAlign: 'center' }}>{buyError}</Text>
                  ) : added && awaiting !== null ? (
                    <>
                      <Row gap={6}><Coin size={22} /><Text style={{ fontFamily: fonts.bold, fontSize: 24 }}>+{(data.wallet.coin_balance - awaiting).toLocaleString()}</Text></Row>
                      <Text muted>New balance {units(data.wallet.coin_balance)}</Text>
                    </>
                  ) : (
                    <Text muted style={{ textAlign: 'center' }}>{U.Spend} are added as soon as the payment provider confirms. Don&apos;t pay again.</Text>
                  )}
                </View>
                <View style={{ flex: 1 }} />
                <Button title={buyError ? 'Try again' : added ? 'Send a gift' : 'Back to wallet'} variant={added ? 'primary' : 'secondary'}
                  onPress={() => { if (buyError) { tryAgain(); return; } setDStep(0); setAwaiting(null); if (added) router.push('/'); }} />
              </ScrollView>
            ) : (
            <>
            {/* Diamonds on one page (owner's pick X3, 21 Nov 2026): balance, reseller banner, recharge tiles with
                "Pay with" chips, and a big "Get 💎 N · Total" button fixed at the bottom. */}
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center', paddingBottom: 24 }}>
              <View style={{ padding: 18, borderRadius: 22, overflow: 'hidden', gap: 2 }}>
                <LinearGradient colors={['#1D4ED8', '#0EA5E9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                <Row gap={8}><Coin size={28} /><Text color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40 }} accessibilityLiveRegion="polite">{data.wallet.coin_balance.toLocaleString()}</Text></Row>
                <Text color="#E0F2FE" style={{ fontFamily: fonts.bold }}>{data.wallet.frozen ? 'On hold while a payment dispute is reviewed' : `Current ${U.spend}`}</Text>
              </View>

              {showResellers && data.resellerCount > 0 && (
                <PressScale onPress={() => router.push('/resellers')} accessibilityRole="link" accessibilityLabel={`JazzCash and Easypaisa: ${resellerOffer(data.resellerDiscount)}`} scaleTo={0.98}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 18, overflow: 'hidden' }}>
                  <LinearGradient colors={['#0EA5E9', '#14B8A6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="caption" color="#E0F2FE" style={{ fontFamily: fonts.bold }}>JazzCash &amp; Easypaisa</Text>
                    <Text color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 15 }}>{resellerOffer(data.resellerDiscount)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={22} color="#FFFFFF" />
                </PressScale>
              )}

              {returnStatus === 'success' && <Text variant="label" accessibilityRole="alert">Payment received — your {U.spend} appear here as soon as it&apos;s confirmed. Don&apos;t pay again.</Text>}
              {returnStatus === 'cancelled' && <Text variant="caption" muted accessibilityRole="alert">Checkout cancelled — you weren&apos;t charged.</Text>}
              {store.pending && <Text variant="caption" muted accessibilityRole="alert">Your store payment is still processing. {U.Spend} are added as soon as it completes. Don&apos;t pay again.</Text>}

              <View style={{ padding: 14, borderRadius: 20, backgroundColor: c.surface, gap: 12 }}>
                <Text variant="h3">{U.SpendOne} recharge</Text>
                {data.pricesFailed ? (
                  <Row gap={10}>
                    <Text variant="bodySmall" muted style={{ flex: 1 }}>Couldn&apos;t load prices for your country.</Text>
                    <Button title="Try again" variant="secondary" onPress={reload} style={{ minHeight: 40, paddingHorizontal: 16 }} />
                  </Row>
                ) : packs.length === 0 ? (
                  <Text variant="bodySmall" muted>
                    {appStoreOnly && data.packages.length > 0 ? `${U.Spend} can't be bought in the app right now.` : `${U.Spend} aren't on sale in your country yet. We'll add your country soon.`}
                  </Text>
                ) : (
                  <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {packs.map((p, i) => {
                      const on = pick?.id === p.id;
                      const tag = p.id === popularId ? 'Popular' : p.id === bestId ? 'Best value' : null;
                      return (
                        <Pop key={p.id} delay={stagger(i, 40)} from={0.9} style={{ width: '31.6%' }}>
                          <PressScale scaleTo={0.96} disabled={buying !== null || store.busy !== null} onPress={() => setSelected(p.id)}
                            accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on}
                            style={{ alignItems: 'center', gap: 2, paddingVertical: 12, borderRadius: 14, backgroundColor: on ? `${c.primary}12` : c.background, borderWidth: 2, borderColor: on ? c.primary : 'transparent' }}>
                            <Row gap={3}><Coin size={13} /><Text style={{ fontFamily: fonts.bold, fontSize: 15 }}>{p.coins.toLocaleString()}</Text></Row>
                            <Text variant="caption" muted style={{ fontFamily: fonts.bold }}>{priceLabel(p)}</Text>
                            {tag && (
                              <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: tag === 'Popular' ? '#F59E0B' : '#16A34A' }}>
                                <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 9 }}>{tag}</Text>
                              </View>
                            )}
                          </PressScale>
                        </Pop>
                      );
                    })}
                  </View>
                )}
                <Text variant="caption" faint>
                  {store.available || appStoreOnly ? 'Charged to your store account' : 'Visa or Mastercard · secure checkout by Stripe'}. {U.Spend} are added only after the payment is confirmed.
                </Text>
              </View>
            </ScrollView>
            {pick && !data.pricesFailed && (
              <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
                <PressScale
                  onPress={() => void buy(pick)}
                  disabled={offline || buying !== null || store.busy !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`Buy ${units(pick.coins)} for ${priceLabel(pick)}`}
                  style={{ borderRadius: 28, overflow: 'hidden', opacity: offline ? 0.5 : 1 }}>
                  <LinearGradient colors={['#E11D5A', '#C2410C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ alignItems: 'center', paddingVertical: 10, minHeight: 56, justifyContent: 'center' }}>
                    {buying !== null || store.busy !== null ? <ActivityIndicator color="#FFFFFF" /> : (
                      <>
                        <Row gap={6}><Text color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 18 }}>Get</Text><Coin size={18} /><Text color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 18 }}>{pick.coins.toLocaleString()}</Text></Row>
                        <Text variant="caption" color="#E0F2FE" style={{ fontFamily: fonts.bold }}>Total {priceLabel(pick)}</Text>
                      </>
                    )}
                  </LinearGradient>
                </PressScale>
              </View>
            )}
            </>
            )}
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
                        <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: t.kind === 'refund' || t.kind === 'chargeback' ? c.violetSurface : c.surface }}>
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
