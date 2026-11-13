import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { U, units } from '@/lib/brand';
import { resolveState, StateView } from '@/components/StateView';
import { Button, Chip, Input, Row, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { rpc, sendMyPayouts } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { formatMoney } from '@/lib/types';

const METHODS = [
  { id: 'easypaisa', label: 'Easypaisa' },
  { id: 'jazzcash', label: 'JazzCash' },
  { id: 'bank', label: 'Bank (IBAN)' },
] as const;

type Withdrawal = { id: string; coins: number; amount_minor: number; currency: string; status: string; auto: boolean; review_note: string | null; created_at: string; payout_method?: { type?: string; account?: string } | null };

const GREEN = '#22C55E';
const WARN = '#F59E0B';

/** 0300 •••• 567: enough to recognise your account, not enough to copy it. */
function maskAccount(a: string) {
  const t = a.replace(/\s/g, '');
  return t.length <= 7 ? t : `${t.slice(0, 4)} •••• ${t.slice(-3)}`;
}

/** Rupees to the paisa, rounded down like the server (floor of amount × rate × 100). */
function pkr(n: number) {
  return (Math.floor(n * 100 + 1e-6) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/** What the host sees for each withdrawal; automatic payouts read "Sending" until they're paid. */
function statusLabel(w: Withdrawal) {
  if (w.status === 'sending' || (w.status === 'approved' && w.auto)) return 'Sending';
  if (w.status === 'requested') return 'In review';
  return w.status === 'approved' ? 'Approved' : w.status === 'paid' ? 'Paid' : 'Rejected';
}

export default function EarningsScreen() {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const track = useAnalytics();
  const offline = useOffline();
  const [coins, setCoins] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]['id']>('easypaisa');
  const [account, setAccount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [tab, setTab] = useState<'withdraw' | 'records'>('withdraw');
  const [editMethod, setEditMethod] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(true);
  const { host } = useProfile();
  const verified = host?.verification_status === 'approved';

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    // Gifts land as tallies first (so a busy host's gifts don't queue); fold ours in for an exact balance.
    // Best-effort: an older server without this RPC still shows the stored balance.
    await supabase.rpc('settle_my_earnings');
    const [earnings, withdrawals, settings, withdrawable] = await Promise.all([
      // '*' so the screen still loads before commission_balance exists on the server.
      supabase.from('creator_earnings').select('*').eq('host_id', userId!).maybeSingle(),
      supabase.from('withdrawals').select('*').eq('host_id', userId!).order('created_at', { ascending: false }).limit(30),
      supabase.from('platform_settings').select('value').eq('key', 'withdrawal').single(),
      // Gifts still inside the hold window can't be withdrawn yet; the server enforces this too.
      supabase.rpc('my_withdrawable_coins'),
    ]);
    // A failed load must show an error, not a zero balance.
    if (earnings.error) throw earnings.error;
    if (withdrawals.error) throw withdrawals.error;
    // pkr_per_coin is what the host is paid per bean; value_pkr_per_coin (optional) is the bean's value
    // before the withdrawal fee, so the difference is the fee.
    const cfg = settings.data?.value as { pkr_per_coin: number | null; value_pkr_per_coin?: number | null; min_coins: number; hold_days?: number } | undefined;
    return {
      earnings: earnings.data ?? { balance: 0, held: 0, lifetime: 0, commission_balance: 0 },
      withdrawals: (withdrawals.data ?? []) as Withdrawal[],
      rate: cfg?.pkr_per_coin ?? null,
      value: cfg?.value_pkr_per_coin && cfg.pkr_per_coin && cfg.value_pkr_per_coin > cfg.pkr_per_coin ? cfg.value_pkr_per_coin : null,
      minCoins: cfg?.min_coins ?? 0,
      holdDays: cfg?.hold_days ?? null,
      withdrawable: withdrawable.error ? null : Number(withdrawable.data ?? 0),
    };
  }, [userId], 'earnings');

  // An automatic payout still waiting to go out: wake the sender (the server only sends this host's
  // own; at most every 30 s), and check again shortly so "Sending" turns into "Paid" on screen.
  const lastWake = useRef(0);
  const waiting = !!data?.withdrawals.some((w) => w.auto && (w.status === 'approved' || w.status === 'sending'));
  useEffect(() => {
    if (!waiting) return;
    if (Date.now() - lastWake.current > 30_000) {
      lastWake.current = Date.now();
      void sendMyPayouts(supabase).then((r) => { if (r && r.sent + r.failed > 0) reload(); });
    }
    const t = setTimeout(reload, 20_000);
    return () => clearTimeout(t);
  }, [waiting, data, supabase, reload]);

  // The account of the last withdrawal is the saved payment method (design C, owner 13 Nov) until you change it.
  const saved = (() => {
    const last = data?.withdrawals.find((w) => w.payout_method?.account);
    const t = last?.payout_method?.type;
    return last?.payout_method?.account && (t === 'easypaisa' || t === 'jazzcash' || t === 'bank') ? { type: t as (typeof METHODS)[number]['id'], account: last.payout_method.account } : null;
  })();
  const [touched, setTouched] = useState(false);
  const effMethod = touched || !saved ? method : saved.type;
  const effAccount = touched || !saved ? account : saved.account;
  const startEditing = () => {
    if (!touched && saved) { setMethod(saved.type); setAccount(saved.account); }
    setTouched(true);
  };
  const editorOpen = editMethod || !saved;

  const amount = Number.parseInt(coins, 10);
  // Agency commission / owner fee share beans (shown apart); everyone must be verified to cash out.
  const commission = Number(data?.earnings.commission_balance ?? 0);
  const max = data ? data.withdrawable ?? data.earnings.balance : 0;
  const amountError = !coins || !data ? null
    : amount < data.minCoins ? `Minimum ${units(data.minCoins, 'earn')}`
    : amount > max ? `You can withdraw up to ${units(max, 'earn')} right now`
    : null;
  const accountError = effAccount && effAccount.trim().length < 6 ? 'Enter the full account number' : null;
  const valid = Number.isFinite(amount) && amount > 0 && !amountError && effAccount.trim().length >= 6;

  const withdraw = async () => {
    setSubmitting(true);
    try {
      const w = await rpc<Withdrawal>(supabase, 'request_withdrawal', { p_coins: amount, p_payout_method: { type: effMethod, account: effAccount.trim() } });
      track('withdrawal_requested', { coins: amount, auto: !!w?.auto });
      setCoins('');
      if (w?.auto) Alert.alert('On its way', "Your payout is being sent. We'll notify you when it arrives.");
      else Alert.alert('Requested', "We'll review your withdrawal and notify you. After your first payout to this account, small withdrawals are sent automatically.");
      reload();
    } catch (e) {
      Alert.alert('Withdrawal failed', friendlyError(e));
    } finally {
      setSubmitting(false);
    }
  };

  const ready = data ? Math.max(0, data.withdrawable ?? data.earnings.balance) : 0;
  const onHold = data ? Math.max(0, data.earnings.balance - ready) : 0;
  const methodLabel = METHODS.find((m) => m.id === effMethod)?.label ?? 'Payment method';

  return (
    <Screen edges={[]}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center', paddingBottom: 40 }}>
            {/* Withdraw page, owner's pick C (Figma "Earnings · Withdraw · 3 options", 13 Nov): Withdraw / Records tabs. */}
            <Row style={{ padding: 4, borderRadius: 10, backgroundColor: c.surface }} >
              {(['withdraw', 'records'] as const).map((t) => (
                <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}
                  style={{ flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center', backgroundColor: tab === t ? c.primary : 'transparent' }}>
                  <Text style={{ fontWeight: '800' }} color={tab === t ? c.primaryText : c.textMuted}>{t === 'withdraw' ? 'Withdraw' : 'Records'}</Text>
                </Pressable>
              ))}
            </Row>

            {tab === 'records' ? (
              data.withdrawals.length === 0 ? <Text muted style={{ textAlign: 'center', paddingVertical: 24 }}>No withdrawals yet.</Text> : data.withdrawals.map((w) => (
                <Row key={w.id} style={{ justifyContent: 'space-between', padding: 14, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
                  <View style={{ flexShrink: 1 }}>
                    <Text style={{ fontWeight: '800' }}>{formatMoney(w.amount_minor, w.currency)}</Text>
                    <Text variant="caption" muted>{w.coins.toLocaleString()} {U.earn} · {new Date(w.created_at).toLocaleDateString()}{w.review_note ? ` · ${w.review_note}` : ''}</Text>
                  </View>
                  <Text variant="label" color={w.status === 'rejected' ? c.danger : w.status === 'paid' ? c.success : c.warning}>{statusLabel(w)}</Text>
                </Row>
              ))
            ) : (
              <>
                {/* Balance: rupees you can take out now, beans ready and on hold, progress to the minimum. */}
                <View style={{ padding: 16, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 12 }}>
                  <Row gap={12}>
                    <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: GREEN }}>
                      <Ionicons name="wallet" size={24} color="#fff" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 28, fontWeight: '800' }} accessibilityLiveRegion="polite">{data.rate !== null ? `Rs ${pkr(ready * data.rate)}` : `${ready.toLocaleString()} ${U.earn}`}</Text>
                      <Text variant="caption" muted>{ready.toLocaleString()} {U.earn} ready · {onHold.toLocaleString()} on hold{data.earnings.held > 0 ? ` · ${data.earnings.held.toLocaleString()} in review` : ''}</Text>
                    </View>
                  </Row>
                  {data.minCoins > 0 && (
                    <>
                      <View style={{ height: 8, borderRadius: 4, backgroundColor: `${GREEN}33`, overflow: 'hidden' }}>
                        <View style={{ width: `${Math.min(100, Math.round((ready / data.minCoins) * 100))}%`, height: 8, backgroundColor: GREEN }} />
                      </View>
                      <Text variant="caption" color={ready >= data.minCoins ? GREEN : c.textMuted}>
                        {ready >= data.minCoins ? `Ready to withdraw — above the ${units(data.minCoins, 'earn')} minimum` : `${(data.minCoins - ready).toLocaleString()} more ${U.earn} to reach the ${units(data.minCoins, 'earn')} minimum`}
                      </Text>
                    </>
                  )}
                  {commission > 0 && <Text variant="caption" muted>{units(commission, 'earn')} are your agency commission or fee share.</Text>}
                  {verified && data.rate !== null && (
                    <View style={{ gap: 6 }}>
                      <Input label={`${U.Earn} to withdraw`} value={coins} onChangeText={(t) => setCoins(t.replace(/\D/g, '').slice(0, 9))} keyboardType="number-pad" placeholder={String(data.minCoins)} error={amountError ?? undefined} />
                      <Row style={{ justifyContent: 'space-between' }}>
                        <Text variant="caption" muted>
                          {Number.isFinite(amount) && amount > 0 ? `You get Rs ${pkr(amount * data.rate)}${data.value ? ` · fee Rs ${pkr(amount * (data.value - data.rate))}` : ''}` : ' '}
                        </Text>
                        <Pressable onPress={() => setCoins(String(ready))} accessibilityRole="button" hitSlop={8}><Text color={c.primary} style={{ fontWeight: '800' }}>All</Text></Pressable>
                      </Row>
                    </View>
                  )}
                </View>

                {/* Payment method: the saved account, or pick one. */}
                {verified && data.rate !== null && (
                  <View style={{ padding: 16, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 10 }}>
                    <Pressable onPress={() => { startEditing(); setEditMethod((v) => !v); }} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontWeight: '800' }}>{effAccount.trim().length >= 6 ? `${methodLabel} · ${maskAccount(effAccount)}` : 'Method'}</Text>
                        <Text variant="caption" muted>{effAccount.trim().length >= 6 ? 'Change payment method' : 'Add a payment method'}</Text>
                      </View>
                      <View style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, backgroundColor: `${c.primary}33` }}>
                        <Ionicons name={editorOpen ? 'chevron-up' : 'arrow-forward'} size={16} color={c.primary} />
                      </View>
                    </Pressable>
                    {editorOpen && (
                      <>
                        <Row gap={8} style={{ flexWrap: 'wrap' }}>
                          {METHODS.map((m) => <Chip key={m.id} label={m.label} selected={effMethod === m.id} onPress={() => { startEditing(); setMethod(m.id); }} />)}
                        </Row>
                        <Input label={effMethod === 'bank' ? 'IBAN' : 'Mobile account number'} value={effAccount} onChangeText={(t) => { startEditing(); setAccount(t); }} autoCapitalize="characters" error={accountError ?? undefined} />
                      </>
                    )}
                  </View>
                )}

                {/* Withdrawal rules (real values from platform_settings.withdrawal). */}
                {data.rate !== null && (
                  <View style={{ padding: 16, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 8 }}>
                    <Pressable onPress={() => setRulesOpen((v) => !v)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={{ flex: 1, fontSize: 15, fontWeight: '800' }}>Withdrawal rules</Text>
                      <Ionicons name={rulesOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={c.textMuted} />
                    </Pressable>
                    {rulesOpen && ([
                      ['Exchange rate', `10,000 ${U.earn} = Rs ${pkr(10000 * data.rate)}`],
                      ['Minimum withdrawal', units(data.minCoins, 'earn')],
                      ...(data.value ? [['Withdrawal fee', `${Math.round((1 - data.rate / data.value) * 1000) / 10}% (included)`]] : []),
                      ...(data.holdDays ? [['New gifts unlock', `after ${data.holdDays} days`]] : []),
                    ] as [string, string][]).map(([k, v]) => (
                      <Row key={k} style={{ justifyContent: 'space-between' }}>
                        <Text muted>{k}</Text>
                        <Text style={{ fontWeight: '800' }}>{v}</Text>
                      </Row>
                    ))}
                  </View>
                )}

                <Row gap={10} style={{ padding: 12, borderRadius: 10, backgroundColor: `${WARN}1F`, borderWidth: 1, borderColor: `${WARN}59` }}>
                  <Ionicons name="shield-checkmark" size={20} color={WARN} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800' }} color={WARN}>Scam prevention</Text>
                    <Text variant="caption" muted>Only withdraw to your own account. Zynalive staff never ask for your codes or password.</Text>
                  </View>
                </Row>

                {!verified ? (
                  <View style={{ gap: 6 }}>
                    <Text muted style={{ textAlign: 'center' }}>Verify your identity before withdrawing — it takes about 2 minutes.</Text>
                    <Button title="Verify identity" onPress={() => router.push('/hosting')} />
                  </View>
                ) : data.rate === null ? (
                  <Text muted style={{ textAlign: 'center' }}>Withdrawals open soon — the payout rate is being finalised.</Text>
                ) : (
                  <Pressable onPress={withdraw} disabled={!valid || offline || submitting} accessibilityRole="button" accessibilityState={{ disabled: !valid || offline || submitting }}
                    style={{ paddingVertical: 15, borderRadius: 12, alignItems: 'center', backgroundColor: GREEN, opacity: !valid || offline || submitting ? 0.5 : 1 }}>
                    <Text color="#fff" style={{ fontSize: 16, fontWeight: '800' }}>{submitting ? 'Sending…' : 'Transfer'}</Text>
                  </Pressable>
                )}
              </>
            )}
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
