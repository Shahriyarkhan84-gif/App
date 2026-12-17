import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';

import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, rememberAuthMethod, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { Button } from '@/components/ui';
import { invokeFn } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { staffAuthClient } from '@/lib/staffAuth';
import { useSupabase } from '@/lib/supabase';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * Sign in with Zynalive ID + password (owner's pick I1 "Classic card", 21 Nov 2026). The server
 * (id-sign-in Edge Function) looks the ID up and checks the password. For a Supabase-Auth staff
 * account (owner, 17 Dec 2026) it returns a Supabase session instead; everyone else gets a one-minute
 * Clerk sign-in ticket, redeemed here as before.
 */
export default function IdLoginGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return <IdLoginScreen />;
}

function IdLoginScreen() {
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
      const result = await invokeFn<{ ticket?: string; supabaseSession?: { access_token: string; refresh_token: string } }>(supabase, 'id-sign-in', {
        id: digits,
        password,
      });
      if (result.supabaseSession) {
        await staffAuthClient.auth.setSession(result.supabaseSession);
        void rememberAuthMethod('id');
        return router.replace('/');
      }
      if (!result.ticket) return setError('Sign-in didn’t finish. Please try again.');
      const attempt = await signIn.create({ strategy: 'ticket', ticket: result.ticket });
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
      <FormError message={error} />
      <Button title="Sign in" loading={loading} disabled={digits.length < 4 || !password} onPress={onSubmit} />
    </AuthShell>
  );
}
