import { useAuth } from '@clerk/clerk-expo';
import * as Linking from 'expo-linking';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';

import { U, units } from '@/lib/brand';
import { Pop, PressScale, stagger } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Button, Coin, glassShadow, Row, Screen, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { reconcilePayments, startCoinCheckout } from '@/lib/api';
import { showResellers } from '@/lib/env';
import { useStoreBilling } from '@/lib/storeBilling';
import { errorDetail, friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { formatMoney, type CoinPackage } from '@/lib/types';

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
  // Wallet design A (13 Nov): pay chips under the packs. JazzCash and Easypaisa go through an official reseller.
  const [payWith, setPayWith] = useState<'card' | 'jazzcash' | 'easypaisa'>('card');
  // After checkout the coins arrive from the payment webhook; show that we're waiting rather than an unchanged balance.
  const [awaiting, setAwaiting] = useState<number | null>(null);
  // Set when Stripe sends the web app back here (?status=success|cancelled).
  const { status: returnStatus } = useLocalSearchParams<{ status?: string }>();

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [wallet, packages, txs, region] = await Promise.all([
      supabase.from('wallets').select('coin_balance,frozen').eq('user_id', userId!).maybeSingle(),
      supabase.from('coin_packages').select('id,name,coins,price_minor,currency,region,store_product_id').eq('active', true).order('sort'),
      supabase.from('coin_transactions').select('id,delta,kind,created_at').eq('user_id', userId!).order('created_at', { ascending: false }).limit(100),
      // Prices follow the country the account was created in (locked); never show other countries'.
      supabase.rpc('my_region'),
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
    return { wallet: wallet.data ?? { coin_balance: 0, frozen: false }, packages: mine as CoinPackage[], pricesFailed, txs: (txs.data ?? []) as Tx[] };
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
    onCredited: () => { track('coin_store_purchase_credited', {}); reload(); },
    onError: showError,
  });
  const storePkg = (p: CoinPackage) => (store.available && p.store_product_id && store.prices[p.store_product_id] ? p.store_product_id : null);
  const priceLabel = (p: CoinPackage) => { const id = storePkg(p); return id ? store.prices[id] : formatMoney(p.price_minor, p.currency); };

  const buy = async (pkg: CoinPackage) => {
    const productId = storePkg(pkg);
    if (productId) {
      track('coin_store_purchase_started', { package_id: pkg.id });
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
        if (paid) setAwaiting(data?.wallet.coin_balance ?? 0);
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

  return (
    <Screen edges={[]}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (() => {
          // The middle pack is selected first.
          const popularId = data.packages.length >= 3 ? data.packages[2].id : null;
          const pick = data.packages.find((p) => p.id === selected) ?? data.packages.find((p) => p.id === popularId) ?? data.packages[1] ?? data.packages[0];
          return (
            <>
            {/* History lives behind the button at the top right, not at the bottom of the page. */}
            <Stack.Screen options={{ headerRight: () => (
              <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" accessibilityLabel="History" hitSlop={10}>
                <Text variant="label">History</Text>
              </Pressable>
            ) }} />
            <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
              <View style={{ padding: 18, borderRadius: 12, backgroundColor: c.primary, gap: 4 }}>
                <Text variant="bodySmall" color="#FFFFFF" style={{ opacity: 0.85 }}>My {U.spend}</Text>
                <Row gap={8}><Coin size={26} /><Text variant="display" color="#FFFFFF" accessibilityLiveRegion="polite">{data.wallet.coin_balance.toLocaleString()}</Text></Row>
                {data.wallet.frozen && <Text variant="caption" color="#FFFFFF" style={{ opacity: 0.85 }}>On hold while a payment dispute is reviewed</Text>}
              </View>

              <View style={{ gap: 10 }}>
                <Text variant="h3">Buy {U.spend}</Text>
                {data.pricesFailed ? (
                  <Row gap={10} style={{ padding: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
                    <Text variant="bodySmall" muted style={{ flex: 1 }}>Couldn&apos;t load prices for your country.</Text>
                    <Button title="Try again" variant="secondary" onPress={reload} style={{ minHeight: 40, paddingHorizontal: 16 }} />
                  </Row>
                ) : data.packages.length === 0 ? (
                  <View style={{ padding: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
                    <Text variant="bodySmall" muted>
                      {U.Spend} aren&apos;t on sale in your country yet. We&apos;ll add your country soon.
                    </Text>
                  </View>
                ) : null}
                <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {data.packages.map((p, i) => {
                    const on = pick?.id === p.id;
                    return (
                      <Pop key={p.id} delay={stagger(i, 50)} from={0.85} style={{ width: '31.8%' }}>
                      <PressScale
                        scaleTo={0.96}
                        disabled={buying !== null || store.busy !== null}
                        onPress={() => setSelected(p.id)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        // The web needs aria-checked on a radio. No custom label: screen readers read the card's own text.
                        aria-checked={on}
                        style={{ width: '100%', paddingVertical: 14, alignItems: 'center', borderRadius: 10, backgroundColor: on ? c.violetSurface : c.surface, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.border, gap: 4 }}
                      >
                        <Coin size={18} />
                        <Text variant="h3" style={{ fontSize: 17 }}>{p.coins.toLocaleString()}</Text>
                        <Text variant="caption" muted>{priceLabel(p)}</Text>
                      </PressScale>
                      </Pop>
                    );
                  })}
                </View>
              </View>

              {awaiting !== null && data.wallet.coin_balance === awaiting && (
                <Row gap={10} style={{ padding: 14, borderRadius: 16, backgroundColor: c.violetSurface, borderWidth: 1, borderColor: c.violetBorder }}>
                  <ActivityIndicator color={c.violetText} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label">Waiting for payment confirmation</Text>
                    <Text variant="caption" muted>{U.Spend} are added as soon as the payment provider confirms. Don&apos;t pay again.</Text>
                  </View>
                </Row>
              )}
              {awaiting === null && returnStatus === 'success' && (
                <Text variant="label" accessibilityRole="alert">Payment received — your {U.spend} appear here as soon as it&apos;s confirmed. Don&apos;t pay again.</Text>
              )}
              {store.pending && (
                <Text variant="caption" muted accessibilityRole="alert">Your store payment is still processing. {U.Spend} are added as soon as it completes. Don&apos;t pay again.</Text>
              )}
              {returnStatus === 'cancelled' && <Text variant="caption" muted accessibilityRole="alert">Checkout cancelled — you weren&apos;t charged.</Text>}
              {awaiting !== null && data.wallet.coin_balance > awaiting && (
                <Text variant="label" color={c.success} accessibilityRole="alert">Payment confirmed — {U.spend} added.</Text>
              )}
              <View accessibilityRole="radiogroup" accessibilityLabel="Pay with" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {([
                  ['card', store.available ? (Platform.OS === 'ios' ? 'App Store' : 'Google Play') : 'Card'],
                  ...(showResellers ? [['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa']] : []),
                ] as [typeof payWith, string][]).map(([key, label]) => {
                  const on = payWith === key;
                  return (
                    <PressScale key={key} scaleTo={0.95} onPress={() => setPayWith(key)} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on}
                      style={{ height: 32, paddingHorizontal: 14, borderRadius: 6, justifyContent: 'center', backgroundColor: on ? c.primary : c.surface, borderWidth: 1, borderColor: on ? c.primary : c.border }}>
                      <Text variant="caption" color={on ? '#FFFFFF' : c.textMuted} style={{ fontSize: 13, fontWeight: on ? '700' : '500' }}>{label}</Text>
                    </PressScale>
                  );
                })}
              </View>
              <Text variant="caption" faint>
                {payWith === 'card'
                  ? `${store.available ? 'Paid through your store account, receipt by email' : 'Secure card checkout by Stripe'}. ${U.Spend} are added only after the payment is confirmed.`
                  : `${payWith === 'jazzcash' ? 'JazzCash' : 'Easypaisa'} payments go through an official reseller on WhatsApp, 30% off.`}
              </Text>
              {payWith !== 'card' ? (
                <Button title={`Pay with ${payWith === 'jazzcash' ? 'JazzCash' : 'Easypaisa'}`} onPress={() => router.push('/resellers')} />
              ) : pick ? (
                <Button
                  title={buying ? 'Opening checkout…' : store.busy ? 'Confirming…' : `Pay ${priceLabel(pick)}`}
                  accessibilityLabel={`Buy ${units(pick.coins)} for ${priceLabel(pick)}`}
                  loading={buying !== null || store.busy !== null}
                  disabled={offline}
                  onPress={() => buy(pick)}
                />
              ) : null}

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
    </Screen>
  );
}
