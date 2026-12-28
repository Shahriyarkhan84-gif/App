import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AuthShell, Field, FormError, isAlreadySignedInError, PENDING_TASK_MESSAGE, pendingTaskMessage, rememberAuthMethod, signInErrorMessage, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { SecondFactorStep } from '@/components/SecondFactorStep';
import { StaffSignIn } from '@/components/StaffSignIn';
import { Button } from '@/components/ui';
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
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••" />
      <Link href={{ pathname: '/forgot-password', params: email.trim() ? { email: email.trim() } : {} }} style={{ alignSelf: 'flex-end', color: c.accent, fontFamily: fonts.bold, paddingVertical: 6 }}>
        Forgot password?
      </Link>
      <FormError message={error} />
      <Button title="Sign in" loading={loading} disabled={!email || !password} onPress={onSubmit} />
    </AuthShell>
  );
}
