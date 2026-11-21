import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Link, Redirect, router } from 'expo-router';
import { useState } from 'react';

import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, rememberAuthMethod, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { Button } from '@/components/ui';
import { invokeFn } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * Sign in with Zynalive ID + password (owner's pick I1 "Classic card", 21 Nov 2026). The server
 * (id-sign-in Edge Function) looks the ID up, has Clerk check the password and returns a one-minute
 * sign-in ticket, which is redeemed here. Staff accounts keep their own sign-in page.
 */
export default function IdLoginGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return <IdLoginScreen />;
}

function IdLoginScreen() {
  const { c } = useTheme();
  const supabase = useSupabase();
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  useRedirectWhenSignedIn();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const digits = id.replace(/\D/g, '');

  const onSubmit = async () => {
    if (!isLoaded) return;
    setError(null);
    setLoading(true);
    try {
      const { ticket } = await invokeFn<{ ticket: string }>(supabase, 'id-sign-in', { id: digits, password });
      const attempt = await signIn.create({ strategy: 'ticket', ticket });
      if (attempt.status !== 'complete') return setError('Sign-in didn’t finish. Please try again.');
      await setActive({ session: attempt.createdSessionId });
      void rememberAuthMethod('id');
      if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
      router.replace('/');
    } catch (err) {
      // Codes from the server (wrong_id_or_password, rate_limited, …) get friendly text; Clerk errors keep theirs.
      setError(errorCode(err) !== 'unknown' ? friendlyError(err) : clerkErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Sign in with ID" subtitle="Use your Zynalive ID number and password.">
      <Field label="Zynalive ID" value={id} onChangeText={(t) => setId(t.replace(/\D/g, '').slice(0, 15))} keyboardType="number-pad" autoComplete="username" placeholder="98317171" />
      <Field label="ID password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••" />
      <Link href="/forgot-password" style={{ alignSelf: 'flex-end', color: c.accent, fontFamily: fonts.bold, paddingVertical: 6 }}>
        Forgot password?
      </Link>
      <FormError message={error} />
      <Button title="Sign in" loading={loading} disabled={digits.length < 4 || !password} onPress={onSubmit} />
    </AuthShell>
  );
}
