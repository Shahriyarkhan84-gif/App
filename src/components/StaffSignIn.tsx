import { useClerk, useSignIn } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';

import { clerkErrorMessage, pendingTaskMessage, rememberAuthMethod } from './AuthForm';
import { OtpInput } from './OtpInput';
import { Text } from './ui';
import { brand } from '@/lib/brand';
import type { PortalHost } from '@/lib/subdomain';
import { fonts } from '@/lib/theme';

// Owner's pick (20 Nov 2026): "B · Split screen, black and gold" (Figma "Staff login — options").
const GOLD = '#F5C542';
const GOLD2 = '#D49B12';
const BLUE = '#38BDF8';
const MUTED = '#A3A3A3';
const FAINT = '#737373';

const COPY: Record<PortalHost, { badge: string; headline: string; points: string[] }> = {
  admin: { badge: 'ADMIN CONSOLE', headline: 'Run Zynalive.\nSafely.', points: ['Users, payments and withdrawals', 'Reports and moderation', 'Events, gifts and settings'] },
  agency: { badge: 'AGENCY PORTAL', headline: 'Grow your hosts.\nTrack your earnings.', points: ['Your hosts and their live hours', 'Applications with your code', 'Earnings and withdrawals'] },
  reseller: { badge: 'RESELLER CENTER', headline: 'Send diamonds.\nTrack your stock.', points: ['Send diamonds by user ID', 'Your stock and history', 'A slip for every sale'] },
};

type CodeStrategy = 'totp' | 'backup_code' | 'email_code' | 'phone_code';

/**
 * Sign-in for admin./agency./reseller.zynalive.com: the person's existing Zynalive account (email or
 * phone + password), then the second step (authenticator code, or a backup code). No sign-up, no
 * Google/Apple and no self-service reset here: staff accounts and resets come from the admin.
 */
export function StaffSignIn({ portal }: { portal: PortalHost }) {
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  const { width } = useWindowDimensions();
  const wide = width >= 860;
  const copy = COPY[portal];

  const [step, setStep] = useState<'password' | 'code'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [strategy, setStrategy] = useState<CodeStrategy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const finish = async (sessionId: string | null) => {
    await setActive!({ session: sessionId });
    void rememberAuthMethod('email');
    if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
    router.replace('/');
  };

  const pickStrategy = (backup = false): CodeStrategy | null => {
    const f = signIn?.supportedSecondFactors ?? [];
    if (backup) return f.some((x) => x.strategy === 'backup_code') ? 'backup_code' : null;
    const s = (['totp', 'email_code', 'phone_code', 'backup_code'] as const).find((k) => f.some((x) => x.strategy === k));
    return s ?? null;
  };

  const sendCode = async (s: CodeStrategy) => {
    const f = signIn?.supportedSecondFactors ?? [];
    const factor = f.find((x) => x.strategy === s);
    if (!signIn || !factor) return;
    if (factor.strategy === 'email_code') await signIn.prepareSecondFactor({ strategy: 'email_code', emailAddressId: factor.emailAddressId });
    if (factor.strategy === 'phone_code') await signIn.prepareSecondFactor({ strategy: 'phone_code', phoneNumberId: factor.phoneNumberId });
  };

  const submitPassword = async () => {
    if (!isLoaded || !identifier.trim() || !password) return;
    setError(null);
    setLoading(true);
    try {
      const attempt = await signIn.create({ identifier: identifier.trim(), password });
      if (attempt.status === 'complete') return await finish(attempt.createdSessionId);
      if (attempt.status === 'needs_second_factor') {
        const s = pickStrategy();
        if (!s) return setError('This account needs a sign-in step we can\'t show here. Ask your Zynalive admin for help.');
        if (s === 'email_code' || s === 'phone_code') await sendCode(s);
        setStrategy(s);
        setCode('');
        setStep('code');
        return;
      }
      setError('This account can\'t sign in here yet. Ask your Zynalive admin for help.');
    } catch (e) {
      setError(clerkErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const submitCode = async (value = code) => {
    if (!signIn || !strategy || value.trim().length < 6) return;
    setError(null);
    setLoading(true);
    try {
      const attempt = await signIn.attemptSecondFactor({ strategy, code: value.trim() });
      if (attempt.status !== 'complete') return setError('That code could not be confirmed. Please try again.');
      await finish(attempt.createdSessionId);
    } catch (e) {
      setError(clerkErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const form = step === 'password' ? (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text variant="display" color="#FFFFFF" style={{ fontSize: 28 }}>Sign in</Text>
        <Text color={MUTED}>Use your {brand.name} account.</Text>
      </View>
      <GoldField label="Email or phone" value={identifier} onChangeText={setIdentifier} placeholder="name@agency.com" autoComplete="username" keyboardType="email-address" />
      <GoldField label="Password" value={password} onChangeText={setPassword} placeholder="Your password" autoComplete="current-password" secure={!show}
        right={<Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button" hitSlop={8}><Text color={GOLD} style={{ fontWeight: '700', fontSize: 13 }}>{show ? 'Hide' : 'Show'}</Text></Pressable>}
        onSubmitEditing={() => void submitPassword()} />
      {error && <Text color="#F87171" accessibilityRole="alert">{error}</Text>}
      <GoldButton title="Continue" loading={loading} disabled={!identifier.trim() || !password} onPress={() => void submitPassword()} />
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(56,189,248,0.35)', backgroundColor: 'rgba(56,189,248,0.08)' }}>
        <Ionicons name="shield-checkmark" size={22} color={BLUE} />
        <View style={{ flex: 1 }}>
          <Text color="#FFFFFF" style={{ fontWeight: '700' }}>Next: a 6-digit code</Text>
          <Text color={MUTED} style={{ fontSize: 13 }}>from Google or Microsoft Authenticator</Text>
        </View>
      </View>
      <Text color={FAINT} style={{ fontSize: 13 }}>Locked out? Your {brand.name} admin can reset your password. Signed up with Google or Apple? Ask the admin to set a password for you.</Text>
    </View>
  ) : (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text variant="display" color="#FFFFFF" style={{ fontSize: 26 }}>Two-step verification</Text>
        <Text color={MUTED}>{strategy === 'backup_code' ? 'Enter one of your backup codes.'
          : strategy === 'totp' ? 'Enter the code from your authenticator app.'
          : 'Enter the code we just sent you.'}</Text>
      </View>
      {strategy === 'backup_code' ? (
        <GoldField label="Backup code" value={code} onChangeText={(v) => { setCode(v); setError(null); }} placeholder="abcd-1234" autoComplete="one-time-code" onSubmitEditing={() => void submitCode()} />
      ) : (
        <OtpInput label="6-digit code" value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void submitCode(v)} error={!!error} disabled={loading} />
      )}
      {strategy === 'totp' && <CodeTimer />}
      {error && <Text color="#F87171" accessibilityRole="alert">{error}</Text>}
      <GoldButton title="Verify and open portal" loading={loading} disabled={code.trim().length < 6} onPress={() => void submitCode()} />
      {strategy !== 'backup_code' && pickStrategy(true) && (
        <Pressable onPress={() => { setStrategy('backup_code'); setCode(''); setError(null); }} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}>
          <Text color={GOLD} style={{ fontWeight: '700' }}>Use a backup code</Text>
        </Pressable>
      )}
      <Pressable onPress={() => { setStep('password'); setError(null); }} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}>
        <Text color={MUTED}>Back</Text>
      </Pressable>
    </View>
  );

  const brandPanel = (
    <LinearGradient colors={['#2A1F04', '#000000']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
      style={wide ? { flex: 1, padding: 48, justifyContent: 'space-between' } : { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 22 }}>
      <View style={{ gap: wide ? 28 : 10 }}>
        <View style={{ gap: 10 }}>
          <Text variant="display" color={GOLD} style={{ fontSize: wide ? 26 : 22 }}>{brand.name}</Text>
          <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(245,197,66,0.6)', backgroundColor: 'rgba(245,197,66,0.15)' }}>
            <Text color={GOLD} style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.5 }}>{copy.badge}</Text>
          </View>
        </View>
        {wide && (
          <>
            <Text variant="display" color="#FFFFFF" style={{ fontSize: 32, lineHeight: 40 }}>{copy.headline}</Text>
            <View style={{ gap: 14 }}>
              {copy.points.map((p) => (
                <View key={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="shield-checkmark" size={18} color={GOLD} />
                  <Text color="#E5E5E5">{p}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </View>
      {wide && <Text color={MUTED} style={{ fontSize: 12 }}>Secured with password + authenticator app</Text>}
    </LinearGradient>
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#000000', flexDirection: wide ? 'row' : 'column' }}>
      {wide ? <View style={{ width: '44%', maxWidth: 560 }}>{brandPanel}</View> : brandPanel}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: wide ? 'center' : 'flex-start', padding: wide ? 64 : 20, paddingTop: wide ? 64 : 8 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: 420, alignSelf: wide ? 'flex-start' : 'center' }}>{form}</View>
      </ScrollView>
    </View>
  );
}

function GoldField({ label, value, onChangeText, placeholder, secure, right, autoComplete, keyboardType, onSubmitEditing }: {
  label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; secure?: boolean; right?: React.ReactNode;
  autoComplete?: 'username' | 'current-password' | 'one-time-code'; keyboardType?: 'email-address'; onSubmitEditing?: () => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text color={MUTED} style={{ fontSize: 12, fontWeight: '600' }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(245,197,66,0.25)', backgroundColor: '#141414', paddingHorizontal: 16 }}>
        <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={FAINT} secureTextEntry={secure}
          autoCapitalize="none" autoCorrect={false} autoComplete={autoComplete} keyboardType={keyboardType} onSubmitEditing={onSubmitEditing}
          accessibilityLabel={label} style={{ flex: 1, color: '#FFFFFF', fontFamily: fonts.regular, fontSize: 15 }} />
        {right}
      </View>
    </View>
  );
}

function GoldButton({ title, onPress, loading, disabled }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || loading} accessibilityRole="button" accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      style={{ borderRadius: 25, overflow: 'hidden', opacity: disabled ? 0.5 : 1 }}>
      <LinearGradient colors={[GOLD, GOLD2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 50, alignItems: 'center', justifyContent: 'center' }}>
        {loading ? <ActivityIndicator color="#1A1200" /> : <Text color="#1A1200" style={{ fontWeight: '800', fontSize: 15 }}>{title}</Text>}
      </LinearGradient>
    </Pressable>
  );
}

/** Authenticator codes change every 30 seconds; the bar shows how long the current one has left. */
function CodeTimer() {
  const [left, setLeft] = useState(() => 30 - (Math.floor(Date.now() / 1000) % 30));
  useEffect(() => {
    const t = setInterval(() => setLeft(30 - (Math.floor(Date.now() / 1000) % 30)), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <View style={{ gap: 6 }} accessibilityLabel={`Code changes in ${left} seconds`}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <LinearGradient colors={[GOLD, GOLD2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 6, width: `${(left / 30) * 100}%` }} />
      </View>
      <Text color={MUTED} style={{ fontSize: 12 }}>Code changes in {left} s</Text>
    </View>
  );
}
