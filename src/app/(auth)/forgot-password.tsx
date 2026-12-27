import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AuthShell, clerkErrorMessage, Field, FormError, isAlreadySignedInError, isUnknownIdentifierError, pendingTaskMessage, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { SecondFactorStep } from '@/components/SecondFactorStep';
import { Button } from '@/components/ui';
import { usePortalHost } from '@/lib/usePortalHost';

/** Staff portals (admin./agency./reseller.) have no self-service reset: staff contact the admin. */
export default function ForgotPasswordScreenGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return <ForgotPasswordScreen />;
}

function ForgotPasswordScreen() {
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  useRedirectWhenSignedIn();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [secondFactor, setSecondFactor] = useState(false);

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

  const onSendCode = () =>
    run(async () => {
      try {
        await signIn!.create({ strategy: 'reset_password_email_code', identifier: email.trim() });
      } catch (err) {
        // This device is already signed in (e.g. a stale screen left open) -- not a failure.
        if (isAlreadySignedInError(err)) return router.replace('/');
        // Never reveal whether an email has an account (same rule id-sign-in/phone-otp apply
        // server-side): act exactly as if a code was sent.
        if (!isUnknownIdentifierError(err)) throw err;
      }
      setCodeSent(true);
    });

  const onReset = () =>
    run(async () => {
      const attempt = await signIn!.attemptFirstFactor({ strategy: 'reset_password_email_code', code: code.trim(), password });
      if (attempt.status === 'complete') {
        await setActive!({ session: attempt.createdSessionId });
        if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
        router.replace('/');
      } else if (attempt.status === 'needs_second_factor') {
        setSecondFactor(true); // password is already changed; finish signing in with the code
      } else {
        setError('Password updated. Please sign in with your new password.');
      }
    });

  if (secondFactor) return <SecondFactorStep onBack={() => router.replace('/sign-in')} />;

  if (codeSent) {
    return (
      <AuthShell title="Set a new password" subtitle={`Enter the code we sent to ${email.trim()}.`}>
        <OtpInput label="Reset code" value={code} onChange={(v) => { setCode(v); setError(null); }} error={!!error} disabled={loading} />
        <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="At least 8 characters" />
        <FormError message={error} />
        <Button title="Reset password" loading={loading} disabled={code.trim().length < 6 || password.length < 8} onPress={onReset} />
        <Button title="Resend code" variant="secondary" disabled={loading} onPress={onSendCode} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a code to set a new password.">
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
      <FormError message={error} />
      <Button title="Send reset code" loading={loading} disabled={!email.trim()} onPress={onSendCode} />
      <Button title="Back to sign in" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))} />
    </AuthShell>
  );
}
