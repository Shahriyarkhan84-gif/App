import { useClerk, useSignUp } from '@clerk/clerk-expo';
import { Link, Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, SocialButtons, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { Button, Text } from '@/components/ui';
import { fonts, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

/** Staff portals (admin./agency./reseller.) have no sign-up: they open the sign-in page. */
export default function SignUpScreenGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return <SignUpScreen />;
}

function SignUpScreen() {
  const { c } = useTheme();
  const { signUp, setActive, isLoaded } = useSignUp();
  const clerk = useClerk();
  useRedirectWhenSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    if (!isLoaded) return;
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      setError(clerkErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const onCreate = () =>
    run(async () => {
      await signUp!.create({ emailAddress: email.trim(), password });
      await signUp!.prepareEmailAddressVerification({ strategy: 'email_code' });
      setAwaitingCode(true);
    });

  // `entered` comes from the code boxes' auto-submit, before the `code` state has updated.
  const onVerify = (entered?: string) =>
    run(async () => {
      const attempt = await signUp!.attemptEmailAddressVerification({ code: (entered ?? code).trim() });
      if (attempt.status === 'complete') {
        await setActive!({ session: attempt.createdSessionId });
        if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
        // Stack.Protected re-evaluates on the next render, but a signed-in
        // user can otherwise be left stranded on this (auth) screen when the
        // group's guard flips mid-navigation; push home explicitly.
        router.replace('/');
      } else if (attempt.status === 'missing_requirements') {
        // replace: Back must not return to the already-used code screen.
        router.replace('/complete-sign-up');
      } else {
        setError('Verification incomplete. Please try again.');
      }
    });

  const [resent, setResent] = useState(false);
  const resendTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resendTimer.current), []);
  const onResend = () =>
    run(async () => {
      await signUp!.prepareEmailAddressVerification({ strategy: 'email_code' });
      setResent(true);
      clearTimeout(resendTimer.current);
      resendTimer.current = setTimeout(() => setResent(false), 30000);
    });

  if (awaitingCode) {
    return (
      <AuthShell title="Check your email" subtitle={`We sent a 6-digit code to ${email}.`}>
        <OtpInput value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void onVerify(v)} error={!!error} disabled={loading} />
        <FormError message={error} />
        <Button title="Verify & continue" loading={loading} disabled={code.length < 6} onPress={() => void onVerify()} />
        {/* A slow or spam-filtered email must not strand the user on this screen. */}
        <Button title={resent ? 'Code sent again' : 'Resend code'} variant="ghost" disabled={loading || resent} onPress={onResend} />
        <Button title="Change email" variant="ghost" disabled={loading} onPress={() => { setAwaitingCode(false); setCode(''); setError(null); setResent(false); clearTimeout(resendTimer.current); }} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Create your account" subtitle="Watch live, chat, send gifts, or go live yourself.">
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="At least 8 characters" />
      <FormError message={error} />
      <Button title="Create account" loading={loading} disabled={!email || password.length < 8} onPress={onCreate} />
      <SocialButtons onError={setError} divider="above" />
      <Text muted style={{ textAlign: 'center' }}>
        Already have an account?{' '}
        <Link href="/sign-in" style={{ color: c.accent, fontFamily: fonts.bold }}>
          Sign in
        </Link>
      </Text>
    </AuthShell>
  );
}
