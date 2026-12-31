import Ionicons from '@expo/vector-icons/Ionicons';
import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { AuthShell, FormError, isAlreadySignedInError, OrDivider, PENDING_TASK_MESSAGE, pendingTaskMessage, rememberAuthMethod, signInErrorMessage, useRedirectWhenSignedIn, useSSOSignIn } from '@/components/AuthForm';
import { PressScale } from '@/components/Motion';
import { SecondFactorStep } from '@/components/SecondFactorStep';
import { StaffSignIn } from '@/components/StaffSignIn';
import { Button, Text } from '@/components/ui';
import { invokeFn } from '@/lib/api';
import { staffAuthClient } from '@/lib/staffAuth';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

export default function SignInScreen() {
  const { c } = useTheme();
  const supabase = useSupabase();
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  // On admin./agency./reseller.zynalive.com: sign in only (no new accounts, no Google/Apple, which can
  // create one, and no self-service password reset: staff contact the admin).
  const portal = usePortalHost();
  useRedirectWhenSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // sso-callback (via /welcome) passes ?notice= when Google/Apple sign-in didn't finish, so the reason shows here.
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const [error, setError] = useState<string | null>(
    notice === 'sso_timeout' ? "Sign-in didn't finish. Please try again." : notice === 'pending_task' ? PENDING_TASK_MESSAGE : null,
  );
  const [loading, setLoading] = useState(false);
  // Clerk's new-device check or the account's two-step verification after a correct password.
  const [secondFactor, setSecondFactor] = useState(false);
  // Same Clerk SSO hook welcome.tsx uses for its own Apple pill — one Apple-SSO code path app-wide.
  const { start, pending } = useSSOSignIn(setError);
  // Apple sign-in isn't offered on Android (matches welcome.tsx's gate).
  const showApple = Platform.OS !== 'android';

  const onSubmit = async () => {
    if (!isLoaded) return;
    setError(null);
    setLoading(true);
    try {
      // Staff/admin accounts signed in through Supabase Auth (owner, 17 Dec 2026;
      // docs/SUPABASE_AUTH_MIGRATION.md, Phase 0) also work on the regular consumer app, with this
      // same email + password. Nobody else has a Supabase Auth login, so this always fails for them
      // and falls straight through to the unchanged Clerk flow below.
      const { data: staffAuth } = await staffAuthClient.auth.signInWithPassword({ email: email.trim(), password });
      if (staffAuth.session) {
        void rememberAuthMethod('email');
        return router.replace('/');
      }
      // Clerk checks the password entirely on its own servers, so this guard is the only place we
      // can count a wrong attempt (5 then blocked until midnight PKT, owner diagram 28 Dec 2026).
      // It doesn't create the session -- signIn.create() below still does that as before.
      await invokeFn(supabase, 'email-sign-in-guard', { email: email.trim(), password });
      const attempt = await signIn.create({ identifier: email.trim(), password });
      if (attempt.status === 'complete') {
        await setActive({ session: attempt.createdSessionId });
        void rememberAuthMethod('email');
        // A session task (e.g. a required step in Clerk) leaves the user signed out of the app.
        if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
        // See sign-up.tsx: push home explicitly rather than rely solely on
        // Stack.Protected's guard re-evaluation.
        router.replace('/');
      } else if (attempt.status === 'needs_second_factor') {
        setSecondFactor(true);
      } else {
        setError('This account needs a sign-in step we can\'t show here. Please reset your password or contact support.');
      }
    } catch (err) {
      // This device is already signed in (e.g. a stale sign-in screen left open) -- not a failure.
      if (isAlreadySignedInError(err)) {
        void rememberAuthMethod('email');
        return router.replace('/');
      }
      setError(signInErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // admin./agency./reseller.zynalive.com: the staff sign-in (owner's pick B, 20 Nov 2026).
  if (portal) return <StaffSignIn portal={portal} />;
  if (secondFactor) return <SecondFactorStep onBack={() => setSecondFactor(false)} />;

  return (
    <AuthShell title="Welcome back" subtitle="Sign in with your email and password.">
      {/* Grouped card (owner's pick, Option A of the sign-in redesign round, 31 Dec 2026): one
          iOS-Settings-style rounded card holding both fields, with a thin separator between them,
          instead of two separate floating fields. */}
      <GroupedCard>
        <GroupedField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
        <GroupedField label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••" last />
      </GroupedCard>
      <Link href={{ pathname: '/forgot-password', params: email.trim() ? { email: email.trim() } : {} }} style={{ alignSelf: 'flex-end', color: c.accent, fontFamily: fonts.bold, paddingVertical: 6 }}>
        Forgot password?
      </Link>
      <FormError message={error} />
      <Button title="Sign in" loading={loading} disabled={!email || !password} onPress={onSubmit} />
      {showApple && (
        <>
          <OrDivider label="or" />
          <AppleButton loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')} />
        </>
      )}
    </AuthShell>
  );
}

/** iOS-Settings-style grouped card: one rounded container holding stacked fields with a thin
 * separator between them (owner's pick, Option A, 31 Dec 2026), instead of separate floating cards. */
function GroupedCard({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: 18, backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.violetBorder, overflow: 'hidden' }}>
      {children}
    </View>
  );
}

/** One row inside the grouped card: a label and the field, side by side, like an iOS Settings row. */
function GroupedField({ label, last, style, onFocus, onBlur, ...props }: TextInputProps & { label: string; last?: boolean }) {
  const { c, type } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16,
        backgroundColor: focused ? c.violetSurface : 'transparent',
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: c.divider,
      }}
    >
      <Text variant="bodySmall" muted={!focused} color={focused ? c.primary : undefined} style={{ width: 82 }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        placeholderTextColor={c.textFaint}
        style={[type.body, { flex: 1, fontFamily: fonts.regular, color: c.text, paddingVertical: 14 }, style]}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        {...props}
      />
    </View>
  );
}

/** Black "Continue with Apple" button, full width, same height/corner radius as the Sign in button
 * (>=44pt tall) — this screen's background is always light, so only the black/white-logo variant is
 * needed here. The Apple glyph is Ionicons' built-in `logo-apple`, not Apple's own certified brand
 * asset (this repo ships no official Apple-brand asset file; matches the icon welcome.tsx already
 * uses for consistency) — flagging in case the owner wants to source the real one later. */
function AppleButton({ loading, onPress }: { loading: boolean; onPress: () => void }) {
  const { radius } = useTheme();
  return (
    <PressScale onPress={onPress} disabled={loading} haptic accessibilityRole="button" accessibilityLabel="Continue with Apple">
      <View style={{ minHeight: 52, borderRadius: radius.pill, backgroundColor: '#000000', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {loading ? <ActivityIndicator color="#FFFFFF" /> : (
          <>
            <Ionicons name="logo-apple" size={20} color="#FFFFFF" />
            <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 16 }}>Continue with Apple</Text>
          </>
        )}
      </View>
    </PressScale>
  );
}
