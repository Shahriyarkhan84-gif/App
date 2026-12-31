import { useClerk, useSignIn } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';

import { clerkErrorMessage, isAlreadySignedInError, pendingTaskMessage, rememberAuthMethod, signInErrorMessage } from './AuthForm';
import { OtpInput } from './OtpInput';
import { Button, GlassPanel, GlowBackdrop, Text } from './ui';
import { friendlyError } from '@/lib/errors';
import { invokeFn, rpc } from '@/lib/api';
import { brand } from '@/lib/brand';
import { staffAuthClient } from '@/lib/staffAuth';
import { useSupabase } from '@/lib/supabase';
import type { PortalHost } from '@/lib/subdomain';
import { fonts, useTheme } from '@/lib/theme';

/** Roles allowed into each portal, checked right after a Supabase-Auth sign-in succeeds (not just
 * deep inside AdminConsole) so a wrong-portal sign-in gets a clear message instead of a silent
 * bounce. Agency/reseller access isn't carried by `profiles.role` (it's membership-based), so those
 * two keep relying on the existing deeper, server-enforced check inside their own portal screens. */
const PORTAL_ROLES: Partial<Record<PortalHost, readonly string[]>> = {
  owner: ['OWNER_ADMIN'],
  admin: ['OWNER_ADMIN', 'SUPER_ADMIN'],
};

const COPY: Record<PortalHost, { badge: string; headline: string; points: string[] }> = {
  admin: { badge: 'ADMIN CONSOLE', headline: 'Run Zynalive.\nSafely.', points: ['Users, payments and withdrawals', 'Reports and moderation', 'Events, gifts and settings'] },
  agency: { badge: 'AGENCY PORTAL', headline: 'Grow your hosts.\nTrack your earnings.', points: ['Your hosts and their live hours', 'Applications with your code', 'Earnings and withdrawals'] },
  reseller: { badge: 'RESELLER CENTER', headline: 'Send diamonds.\nTrack your stock.', points: ['Send diamonds by user ID', 'Your stock and history', 'A slip for every sale'] },
  owner: { badge: 'OWNER CONSOLE', headline: 'Everything in Zynalive.\nYours alone.', points: ['Admins & staff, roles and resets', 'Security & two-step enforcement', 'Everything the admin console has'] },
};

type CodeStrategy = 'totp' | 'backup_code' | 'email_code' | 'phone_code';

/**
 * A wrong-portal sign-in creates a real Supabase Auth session the instant the password checks out,
 * before this component's own role check even starts awaiting -- `RootNavigator` (`_layout.tsx`)
 * reacts to that session right away and swaps this whole screen out from under the in-flight
 * `submitPassword()` call, so a later `setError(...)` lands on an unmounted component and is lost
 * (31 Dec 2026). Carried here instead of in state, and read back once the sign-in form remounts.
 */
let pendingStaffSignInError: string | null = null;

/**
 * Sign-in for admin./agency./reseller.zynalive.com: the person's existing Zynalive account (email or
 * phone + password), then the second step (authenticator code, or a backup code). No sign-up, no
 * Google/Apple and no self-service reset here: staff accounts and resets come from the admin.
 * Sunset coral kit, matching the panels behind it (owner, 17 Dec 2026).
 */
export function StaffSignIn({ portal }: { portal: PortalHost }) {
  const supabase = useSupabase();
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 860;
  const copy = COPY[portal];

  const [step, setStep] = useState<'password' | 'code'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [strategy, setStrategy] = useState<CodeStrategy | null>(null);
  const [error, setError] = useState<string | null>(() => {
    const e = pendingStaffSignInError;
    pendingStaffSignInError = null;
    return e;
  });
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
    // Read straight from state, not from event targets or stale closures -- these come from
    // controlled <TextInput>s (onChangeText -> setIdentifier/setPassword), so this always sends
    // exactly what's in the fields, autofilled or typed.
    const email = identifier.trim();
    if (!isLoaded || !email || !password) return;
    setError(null);
    setLoading(true);
    try {
      // Staff accounts moving off Clerk (owner, 17 Dec 2026; docs/SUPABASE_AUTH_MIGRATION.md, Phase 0)
      // sign in here first. Existing Clerk staff have no matching Supabase Auth login, so this always
      // fails for them (a plain "wrong credentials" response) and falls straight through to the
      // unchanged Clerk flow below.
      const { data: staffAuth, error: staffError } = await staffAuthClient.auth.signInWithPassword({ email, password });
      if (staffAuth.session) {
        // Right-password check passed, but AdminConsole's own role check is deep inside the portal
        // screen -- check here too so a wrong-portal sign-in gets a message instead of bouncing.
        // Enumeration-safe deliberately: this runs only on this device's own just-created session,
        // so it can't be used to probe anyone else's role. `profiles` has no table grant for
        // `authenticated` (every read goes through a security definer RPC, never a raw `.from()`
        // read) -- `my_staff_role()` below, not `.from('profiles')`, which 403'd and (since its
        // error was never checked, only its data) looked exactly like "no access" even on a plain
        // server/permission failure, signing the account straight back out (31 Dec 2026, confirmed
        // against a live reproduction's network trace: the 403 on profiles was immediately followed
        // by a POST to /auth/v1/logout).
        const allowed = PORTAL_ROLES[portal];
        if (allowed) {
          try {
            const role = await rpc<string | null>(supabase, 'my_staff_role');
            if (!role || !allowed.includes(role)) {
              // scope: 'local' -- this is "wrong portal for this account," not a security incident;
              // it must not end every other device this account is signed in on.
              await staffAuthClient.auth.signOut({ scope: 'local' });
              pendingStaffSignInError = friendlyError({ code: 'staff_no_portal_access' });
              return setError(pendingStaffSignInError);
            }
          } catch (e) {
            // A genuine server/permission error here is not "no access" -- don't sign out over it.
            return setError(friendlyError(e));
          }
        }
        void rememberAuthMethod('email');
        return router.replace('/');
      }
      if (staffError) {
        const status = (staffError as { status?: number }).status;
        if (status === 429) return setError(friendlyError({ code: 'staff_too_many_attempts' }));
        // A genuine network/server problem (Supabase unreachable, 5xx) vs. "wrong credentials"
        // (400 invalid_credentials, including an account with no password set -- Google/Apple
        // sign-up never gets one here, same enumeration-safe wording as wrong_id_or_password).
        if (status !== undefined && status !== 400) return setError(friendlyError({ code: 'staff_sign_in_unavailable' }));
      }
      // Same server-side lockout as the consumer sign-in screen (5 then blocked until midnight
      // PKT). Only email identifiers go through it -- email-sign-in-guard checks a Clerk email
      // lookup, which a phone identifier would never match.
      if (email.includes('@')) await invokeFn(supabase, 'email-sign-in-guard', { email, password });
      const attempt = await signIn.create({ identifier: email, password });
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
      // Neither Supabase Auth nor Clerk recognised this email/password combination at all.
      setError(friendlyError({ code: 'staff_wrong_email_or_password' }));
    } catch (e) {
      // This device is already signed in (e.g. a stale sign-in screen left open) -- not a failure.
      if (isAlreadySignedInError(e)) {
        void rememberAuthMethod('email');
        return router.replace('/');
      }
      setError(signInErrorMessage(e));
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
        <Text variant="display" color={c.text} style={{ fontSize: 28 }}>Sign in</Text>
        <Text color={c.textMuted}>Use your {brand.name} account.</Text>
      </View>
      <CoralField label="Email or phone" value={identifier} onChangeText={setIdentifier} placeholder="name@agency.com" autoComplete="username" keyboardType="email-address" nativeID="staff-sign-in-email" />
      <CoralField label="Password" value={password} onChangeText={setPassword} placeholder="Your password" autoComplete="current-password" nativeID="staff-sign-in-password" secure={!show}
        right={<Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button" hitSlop={8}><Text color={c.primary} style={{ fontWeight: '700', fontSize: 13 }}>{show ? 'Hide' : 'Show'}</Text></Pressable>}
        onSubmitEditing={() => void submitPassword()} />
      {error && <Text color={c.danger} accessibilityRole="alert">{error}</Text>}
      <Button title="Continue" loading={loading} disabled={!identifier.trim() || !password} onPress={() => void submitPassword()} />
      {/* ID sign-in skips the second factor, so it's only offered where the server still allows it:
          agency/reseller staff, until they confirm two-step verification (see id-login.tsx). admin./
          h1. are always refused there — OWNER_ADMIN/SUPER_ADMIN get a staff password directly. */}
      {(portal === 'agency' || portal === 'reseller') && (
        <Link href="/id-login" style={{ alignSelf: 'center', padding: 6, color: c.primary, fontFamily: fonts.bold }}>
          Sign in with Zynalive ID instead
        </Link>
      )}
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: `${c.accent}59`, backgroundColor: `${c.accent}14` }}>
        <Ionicons name="shield-checkmark" size={22} color={c.accent} />
        <View style={{ flex: 1 }}>
          <Text color={c.text} style={{ fontWeight: '700' }}>Next: a 6-digit code</Text>
          <Text color={c.textMuted} style={{ fontSize: 13 }}>from Google or Microsoft Authenticator</Text>
        </View>
      </View>
      <Text color={c.textFaint} style={{ fontSize: 13 }}>Locked out? Your {brand.name} admin can reset your password. Signed up with Google or Apple? Ask the admin to set a password for you.</Text>
    </View>
  ) : (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text variant="display" color={c.text} style={{ fontSize: 26 }}>Two-step verification</Text>
        <Text color={c.textMuted}>{strategy === 'backup_code' ? 'Enter one of your backup codes.'
          : strategy === 'totp' ? 'Enter the code from your authenticator app.'
          : 'Enter the code we just sent you.'}</Text>
      </View>
      {strategy === 'backup_code' ? (
        <CoralField label="Backup code" value={code} onChangeText={(v) => { setCode(v); setError(null); }} placeholder="abcd-1234" autoComplete="one-time-code" onSubmitEditing={() => void submitCode()} />
      ) : (
        <OtpInput label="6-digit code" value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void submitCode(v)} error={!!error} disabled={loading} />
      )}
      {strategy === 'totp' && <CodeTimer />}
      {error && <Text color={c.danger} accessibilityRole="alert">{error}</Text>}
      <Button title="Verify and open portal" loading={loading} disabled={code.trim().length < 6} onPress={() => void submitCode()} />
      {strategy !== 'backup_code' && pickStrategy(true) && (
        <Pressable onPress={() => { setStrategy('backup_code'); setCode(''); setError(null); }} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}>
          <Text color={c.primary} style={{ fontWeight: '700' }}>Use a backup code</Text>
        </Pressable>
      )}
      <Pressable onPress={() => { setStep('password'); setError(null); }} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}>
        <Text color={c.textMuted}>Back</Text>
      </Pressable>
    </View>
  );

  const brandPanel = (
    <View style={wide ? { flex: 1, padding: 48, justifyContent: 'space-between' } : { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 22 }}>
      <View style={{ gap: wide ? 28 : 10 }}>
        <View style={{ gap: 10 }}>
          <Text variant="display" color={c.primary} style={{ fontSize: wide ? 26 : 22 }}>{brand.name}</Text>
          <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: `${c.primary}59`, backgroundColor: `${c.primary}1F` }}>
            <Text color={c.primary} style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.5 }}>{copy.badge}</Text>
          </View>
        </View>
        {wide && (
          <>
            <Text variant="display" color={c.text} style={{ fontSize: 32, lineHeight: 40 }}>{copy.headline}</Text>
            <View style={{ gap: 14 }}>
              {copy.points.map((p) => (
                <View key={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="shield-checkmark" size={18} color={c.primary} />
                  <Text color={c.text}>{p}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </View>
      {wide && <Text color={c.textFaint} style={{ fontSize: 12 }}>Secured with password + authenticator app</Text>}
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
      <GlowBackdrop />
      {wide ? <View style={{ width: '44%', maxWidth: 560 }}>{brandPanel}</View> : brandPanel}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: wide ? 'center' : 'flex-start', padding: wide ? 64 : 20, paddingTop: wide ? 64 : 8 }} keyboardShouldPersistTaps="handled">
        <GlassPanel radius={24} style={{ padding: wide ? 32 : 20, width: '100%', maxWidth: 420, alignSelf: wide ? 'flex-start' : 'center' }}>{form}</GlassPanel>
      </ScrollView>
    </View>
  );
}

function CoralField({ label, value, onChangeText, placeholder, secure, right, autoComplete, keyboardType, onSubmitEditing, nativeID }: {
  label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; secure?: boolean; right?: React.ReactNode;
  autoComplete?: 'username' | 'current-password' | 'one-time-code'; keyboardType?: 'email-address'; onSubmitEditing?: () => void; nativeID?: string;
}) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text color={c.textMuted} style={{ fontSize: 12, fontWeight: '600' }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceRaised, paddingHorizontal: 16 }}>
        {/* nativeID -> a stable DOM id on web, alongside autoComplete, so Safari's password manager
            reliably recognises and fills these fields across reloads. */}
        <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={c.textFaint} secureTextEntry={secure}
          autoCapitalize="none" autoCorrect={false} autoComplete={autoComplete} keyboardType={keyboardType} onSubmitEditing={onSubmitEditing}
          nativeID={nativeID} textContentType={autoComplete === 'current-password' ? 'password' : autoComplete === 'username' ? 'username' : undefined}
          accessibilityLabel={label} style={{ flex: 1, color: c.text, fontFamily: fonts.regular, fontSize: 15 }} />
        {right}
      </View>
    </View>
  );
}

/** Authenticator codes change every 30 seconds; the bar shows how long the current one has left. */
function CodeTimer() {
  const { c } = useTheme();
  const [left, setLeft] = useState(() => 30 - (Math.floor(Date.now() / 1000) % 30));
  useEffect(() => {
    const t = setInterval(() => setLeft(30 - (Math.floor(Date.now() / 1000) % 30)), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <View style={{ gap: 6 }} accessibilityLabel={`Code changes in ${left} seconds`}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
        <View style={{ height: 6, width: `${(left / 30) * 100}%`, borderRadius: 3, backgroundColor: c.primary }} />
      </View>
      <Text color={c.textMuted} style={{ fontSize: 12 }}>Code changes in {left} s</Text>
    </View>
  );
}
