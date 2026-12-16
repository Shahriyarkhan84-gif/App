import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth, useUser } from '@clerk/clerk-expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { U, units } from '@/lib/brand';
import { resolveState, StateView } from './StateView';
import { WithdrawPhoneSheet } from './WithdrawPhoneSheet';
import { ChoiceIcon, ChoiceRow, HeaderBack, StepBar, StepQuestion, useStepBack } from './StepFlow';
import { Bean, Button, Input, Row, Text } from './ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { rpc, sendMyPayouts } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import type { Withdrawal } from '@/lib/withdrawals';

const METHODS = [
  { id: 'easypaisa', label: 'Easypaisa' },
  { id: 'jazzcash', label: 'JazzCash' },
  { id: 'bank', label: 'Bank (IBAN)' },
] as const;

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

const STEPS = ['Amount', 'Account', 'Review'] as const;

/**
 * Earnings, step by step (owner's pick W1 "Stepper bar", 21 Nov 2026): the balance page, then
 * 1. Amount · 2. Account · 3. Review. Inside the wallet's Earnings tab the wallet owns the step and the header.
 */
export function EarningsFlow({ embedded, step: stepProp, onStep }: { embedded?: boolean; step?: number; onStep?: (n: number) => void } = {}) {
  const [ownStep, setOwnStep] = useState(0);
  const step = stepProp ?? ownStep;
  const setStep = onStep ?? setOwnStep;
  const back = useCallback(() => setStep(Math.max(0, step - 1)), [setStep, step]);
  useStepBack(embedded ? 0 : step, back);
  const supabase = useSupabase();
  const { userId, getToken } = useAuth();
  const { c } = useTheme();
  const track = useAnalytics();
  const offline = useOffline();
  const [coins, setCoins] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]['id']>('easypaisa');
  const [account, setAccount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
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

  // Phone number check before every withdrawal (design A, 14 Nov).
  const { user } = useUser();
  const [phoneCheck, setPhoneCheck] = useState(false);
  const startWithdraw = () => {
    if (!user?.phoneNumbers.some((p) => p.verification?.status === 'verified')) {
      Alert.alert('Add your phone number', 'For your safety, every withdrawal is confirmed with a code sent to your phone. Add and verify your number first.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Add number', onPress: () => router.push('/account/phone') },
      ]);
      return;
    }
    setPhoneCheck(true);
  };

  const withdraw = async () => {
    setPhoneCheck(false);
    setSubmitting(true);
    try {
      // A fresh session token, so the server sees the code check that just happened (fva claim).
      await getToken({ skipCache: true });
      const w = await rpc<Withdrawal>(supabase, 'request_withdrawal', { p_coins: amount, p_payout_method: { type: effMethod, account: effAccount.trim() } });
      track('withdrawal_requested', { coins: amount, auto: !!w?.auto });
      setCoins('');
      setStep(0);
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
  const canWithdraw = verified && data?.rate != null;
  const goStep = (n: number) => { setStep(n); };
  const accountOk = effAccount.trim().length >= 6;
  const quick = data ? [10000, 25000].filter((n) => n >= data.minCoins && n < ready) : [];

  return (
    <>
      {!embedded && (
        <Stack.Screen options={{
          title: step === 0 ? U.Earn : 'Withdraw',
          headerLeft: step > 0 ? () => <HeaderBack onPress={back} /> : undefined,
          headerRight: () => step > 0 ? <Text variant="caption" muted style={{ fontFamily: fonts.bold }}>Step {step} of 3</Text> : (
            <Pressable onPress={() => router.push('/withdrawal-records')} accessibilityRole="button" hitSlop={8}
              style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ fontWeight: '800' }}>Record</Text>
            </Pressable>
          ),
        }} />
      )}
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center', paddingBottom: 40, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
            {step > 0 && <StepBar step={step - 1} labels={STEPS} />}

            {step === 0 && (
              <>
                {/* Balance: rupees you can take out now, beans ready and on hold, progress to the minimum. */}
                <View style={{ padding: 18, borderRadius: 24, overflow: 'hidden', gap: 10 }}>
                  <LinearGradient colors={['#B45309', '#F59E0B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Row gap={6}><Bean size={18} /><Text color="#FFFFFF" style={{ fontFamily: fonts.bold }}>My {U.earn}</Text></Row>
                  <Text color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40 }} accessibilityLiveRegion="polite">{data.earnings.balance.toLocaleString()}</Text>
                  <Text variant="caption" color="#FFF7ED">
                    {ready.toLocaleString()} ready · {onHold.toLocaleString()} on hold{data.earnings.held > 0 ? ` · ${data.earnings.held.toLocaleString()} in review` : ''}{data.rate !== null ? ` · ≈ Rs ${pkr(ready * data.rate)}` : ''}
                  </Text>
                  {data.minCoins > 0 && (
                    <>
                      <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' }}>
                        <View style={{ width: `${Math.min(100, Math.round((ready / data.minCoins) * 100))}%`, height: 6, backgroundColor: '#FFFFFF' }} />
                      </View>
                      <Text variant="caption" color="#FFFFFF">
                        {ready >= data.minCoins ? `Ready to withdraw — above the ${units(data.minCoins, 'earn')} minimum` : `${(data.minCoins - ready).toLocaleString()} more ${U.earn} to reach the ${units(data.minCoins, 'earn')} minimum`}
                      </Text>
                    </>
                  )}
                  {commission > 0 && <Text variant="caption" color="#FFF7ED">{units(commission, 'earn')} are your agency commission or fee share.</Text>}
                </View>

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

                <Row gap={10} style={{ padding: 12, borderRadius: 14, backgroundColor: `${WARN}1F`, borderWidth: 1, borderColor: `${WARN}59` }}>
                  <Ionicons name="shield-checkmark" size={20} color={WARN} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800' }} color={WARN}>Scam prevention</Text>
                    <Text variant="caption" muted>Only withdraw to your own account. Zynalive staff never ask for your codes or password.</Text>
                  </View>
                </Row>
                <View style={{ flex: 1 }} />
                {!verified ? (
                  <View style={{ gap: 6 }}>
                    <Text muted style={{ textAlign: 'center' }}>Verify your identity before withdrawing — it takes about 2 minutes.</Text>
                    <Button title="Verify identity" onPress={() => router.push('/hosting')} />
                  </View>
                ) : data.rate === null ? (
                  <Text muted style={{ textAlign: 'center' }}>Withdrawals open soon — the payout rate is being finalised.</Text>
                ) : (
                  <Button title="Withdraw" disabled={offline || ready < data.minCoins} onPress={() => goStep(1)} />
                )}
              </>
            )}

            {step === 1 && canWithdraw && data.rate !== null && (
              <>
                <StepQuestion title={`How many ${U.earn}?`} sub={`${ready.toLocaleString()} ${U.earn} ready · minimum ${data.minCoins.toLocaleString()}`} />
                <View style={{ padding: 16, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 6 }}>
                  <Input label={`${U.Earn} to withdraw`} value={coins} onChangeText={(t) => setCoins(t.replace(/\D/g, '').slice(0, 9))} keyboardType="number-pad" placeholder={String(data.minCoins)} error={amountError ?? undefined}
                    style={{ fontSize: 28, fontFamily: fonts.display }} />
                  <Text color={c.primary} style={{ fontFamily: fonts.bold }}>
                    {Number.isFinite(amount) && amount > 0 ? `You get about Rs ${pkr(amount * data.rate)}${data.value ? ` · fee Rs ${pkr(amount * (data.value - data.rate))}` : ''}` : ' '}
                  </Text>
                </View>
                <Row gap={8}>
                  {[...quick.map((n) => [String(n), n.toLocaleString()] as const), [String(ready), 'All'] as const].map(([v, label]) => (
                    <Pressable key={label} onPress={() => setCoins(v)} accessibilityRole="button" style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 14, borderWidth: coins === v ? 2 : 1,
                      borderColor: coins === v ? c.primary : c.border, backgroundColor: coins === v ? `${c.primary}14` : c.surface }}>
                      <Text style={{ fontFamily: fonts.bold }} color={coins === v ? c.primary : c.text}>{label}</Text>
                    </Pressable>
                  ))}
                </Row>
                <View style={{ flex: 1 }} />
                <Button title="Next" disabled={!Number.isFinite(amount) || amount <= 0 || !!amountError} onPress={() => goStep(2)} />
              </>
            )}

            {step === 2 && canWithdraw && (
              <>
                <StepQuestion title="Where should we send it?" />
                {METHODS.map((m) => (
                  <ChoiceRow key={m.id} selected={effMethod === m.id} onPress={() => { startEditing(); setMethod(m.id); }}
                    icon={<ChoiceIcon name={m.id === 'bank' ? 'business' : 'phone-portrait'} color={m.id === 'easypaisa' ? '#16A34A' : m.id === 'jazzcash' ? '#DC2626' : '#2563EB'} />}
                    title={m.label} sub={effMethod === m.id && accountOk ? maskAccount(effAccount) : m.id === 'bank' ? 'IBAN' : 'Mobile account'} />
                ))}
                <Input label={effMethod === 'bank' ? 'IBAN' : 'Mobile account number'} value={effAccount} onChangeText={(t) => { startEditing(); setAccount(t); }} autoCapitalize="characters" error={accountError ?? undefined} />
                <Text variant="caption" muted>Only withdraw to your own account.</Text>
                <View style={{ flex: 1 }} />
                <Button title="Next" disabled={!accountOk} onPress={() => goStep(3)} />
              </>
            )}

            {step === 3 && canWithdraw && data.rate !== null && (
              <>
                <StepQuestion title="Check and confirm" />
                <View style={{ padding: 16, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 12 }}>
                  {([
                    [U.Earn, amount.toLocaleString()],
                    ['You get', `Rs ${pkr(amount * data.rate)}`],
                    ...(data.value ? [['Fee (included)', `Rs ${pkr(amount * (data.value - data.rate))}`]] : []),
                    ['To', `${methodLabel} · ${maskAccount(effAccount)}`],
                  ] as [string, string][]).map(([k, v]) => (
                    <Row key={k} style={{ justifyContent: 'space-between' }}>
                      <Text muted>{k}</Text>
                      <Text style={{ fontFamily: fonts.bold, flexShrink: 1, textAlign: 'right' }}>{v}</Text>
                    </Row>
                  ))}
                </View>
                <Row gap={8} style={{ padding: 12, borderRadius: 14, backgroundColor: `${GREEN}1F` }}>
                  <Ionicons name="shield-checkmark" size={20} color={GREEN} />
                  <Text variant="caption" style={{ flex: 1 }}>We&apos;ll text a code to your phone to confirm it&apos;s you.</Text>
                </Row>
                <View style={{ flex: 1 }} />
                <Button title={submitting ? 'Sending…' : `Withdraw Rs ${pkr(amount * data.rate)}`} loading={submitting} disabled={!valid || offline || submitting} onPress={startWithdraw} />
              </>
            )}
          </ScrollView>
        )}
      </StateView>
      <WithdrawPhoneSheet visible={phoneCheck} onClose={() => setPhoneCheck(false)} onVerified={() => void withdraw()}
        amountLabel={data?.rate && Number.isFinite(amount) && amount > 0 ? `Rs ${pkr(amount * data.rate)}` : ''} />
    </>
  );
}
