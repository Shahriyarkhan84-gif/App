import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, rememberAuthMethod, SocialButtons, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { SecondFactorStep } from '@/components/SecondFactorStep';
import { Button, Text } from '@/components/ui';
import { PORTAL_TITLES } from '@/lib/subdomain';
import { fonts, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

export default function SignInScreen() {
  const { c } = useTheme();
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  // On admin./agency./reseller.zynalive.com: sign in only (no new accounts, no Google/Apple, which can
  // create one, and no self-service password reset: staff contact the admin).
  const portal = usePortalHost();
  useRedirectWhenSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Clerk's new-device check or the account's two-step verification after a correct password.
  const [secondFactor, setSecondFactor] = useState(false);

  const onSubmit = async () => {
    if (!isLoaded) return;
    setError(null);
    setLoading(true);
    try {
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
      setError(clerkErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (secondFactor) return <SecondFactorStep onBack={() => setSecondFactor(false)} />;

  return (
    <AuthShell title={portal ? PORTAL_TITLES[portal].title : 'Welcome back'} subtitle={portal ? PORTAL_TITLES[portal].subtitle : 'Sign in to join the live rooms.'} hideBack={!!portal}>
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••" />
      {portal ? (
        <Text muted style={{ alignSelf: 'flex-end', paddingVertical: 6 }}>Forgot password? Contact the admin.</Text>
      ) : (
        <Link href={{ pathname: '/forgot-password', params: email.trim() ? { email: email.trim() } : {} }} style={{ alignSelf: 'flex-end', color: c.accent, fontFamily: fonts.bold, paddingVertical: 6 }}>
          Forgot password?
        </Link>
      )}
      <FormError message={error} />
      <Button title="Sign in" loading={loading} disabled={!email || !password} onPress={onSubmit} />
      {portal ? (
        <View style={{ gap: 6 }}>
          <Text muted style={{ textAlign: 'center' }}>No account here? Ask the Zynalive owner to give your account access.</Text>
          <Text muted style={{ textAlign: 'center' }}>Signed up with Google or Apple? This page needs a password: ask the admin to set one for you.</Text>
        </View>
      ) : (
        <>
          <SocialButtons onError={setError} divider="above" />
          <Text muted style={{ textAlign: 'center' }}>
            New here?{' '}
            <Link href="/sign-up" style={{ color: c.primary, fontFamily: fonts.bold }}>
              Create an account
            </Link>
          </Text>
        </>
      )}
    </AuthShell>
  );
}
