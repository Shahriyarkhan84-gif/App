import { useClerk, useSignIn } from '@clerk/clerk-expo';
import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, rememberAuthMethod, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { Button, Text } from '@/components/ui';
import { invokeFn } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { toE164 } from '@/lib/phone';
import { useSupabase } from '@/lib/supabase';
import { usePortalHost } from '@/lib/usePortalHost';

// Most Zynalive users are in Pakistan; the code can be changed for any country.
const DEFAULT_COUNTRY = '+92';

/**
 * Sign in or sign up with a phone number and an SMS code (owner, 20 Nov 2026: "user can sign up
 * with number but not required"). Phone is one more way in, never a required field. A known number
 * signs in; a new one creates the account. The code is sent and checked by Didit (owner, 9 Dec 2026),
 * through the phone-otp Edge Function, which then hands back a one-minute Clerk sign-in ticket.
 */
export default function PhoneScreenGate() {
  const portal = usePortalHost();
  // Staff portals sign in with email and password only.
  if (portal) return <Redirect href="/sign-in" />;
  return <PhoneScreen />;
}

function PhoneScreen() {
  const { signIn, setActive, isLoaded } = useSignIn();
  const clerk = useClerk();
  const supabase = useSupabase();
  useRedirectWhenSignedIn();
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  // Set once Didit has sent a code; ties the check to that exact code.
  const [sent, setSent] = useState<{ verificationId: string | null; channel: 'whatsapp' | 'sms' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const resendTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resendTimer.current), []);
  const phone = toE164(country, number);

  const run = async (fn: () => Promise<void>) => {
    if (!isLoaded) return;
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      // Codes from the server (wrong_code, rate_limited, …) get friendly text; Clerk errors keep theirs.
      setError(errorCode(err) !== 'unknown' ? friendlyError(err) : clerkErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // Didit sends the code (owner, 9 Dec 2026: "use Didit for phone OTP"): WhatsApp first, SMS when
  // WhatsApp can't deliver (owner, 10 Dec 2026), or SMS only when the person asks for it.
  const sendCode = async (channel?: 'sms') => {
    const res = await invokeFn<{ verification_id: string | null; channel?: 'whatsapp' | 'sms' | null }>(supabase, 'phone-otp', { action: 'send', phone, ...(channel ? { channel } : {}) });
    setSent({ verificationId: res.verification_id ?? null, channel: res.channel === 'whatsapp' ? 'whatsapp' : 'sms' });
  };

  const onSend = () => run(sendCode);

  // `entered` comes from the code boxes' auto-submit, before the `code` state has updated.
  const onVerify = (entered?: string) =>
    run(async () => {
      const value = (entered ?? code).trim();
      // The server checks the code with Didit, then finds (or creates) the account for this number and
      // returns a one-minute sign-in ticket, as ID login does.
      const { ticket } = await invokeFn<{ ticket: string }>(supabase, 'phone-otp', { action: 'verify', phone, code: value, verification_id: sent?.verificationId ?? undefined });
      const attempt = await signIn!.create({ strategy: 'ticket', ticket });
      if (attempt.status !== 'complete') return setError('Sign-in didn’t finish. Please try again.');
      await setActive!({ session: attempt.createdSessionId });
      void rememberAuthMethod('phone');
      if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
      router.replace('/');
    });

  const onResend = (channel?: 'sms') =>
    run(async () => {
      await sendCode(channel);
      setCode('');
      setResent(true);
      clearTimeout(resendTimer.current);
      resendTimer.current = setTimeout(() => setResent(false), 30000);
    });

  if (sent) {
    return (
      <AuthShell title="Enter the code" subtitle={sent.channel === 'whatsapp' ? `We sent a code on WhatsApp to ${phone}.` : `We sent a code by SMS to ${phone}.`}>
        <OtpInput value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void onVerify(v)} error={!!error} disabled={loading} />
        <FormError message={error} />
        <Button title="Verify & continue" loading={loading} disabled={code.length < 6} onPress={() => void onVerify()} />
        <Button title={resent ? 'Code sent again' : 'Resend code'} variant="ghost" disabled={loading || resent} onPress={() => onResend()} />
        {sent.channel === 'whatsapp' && <Button title="No WhatsApp? Send by SMS instead" variant="ghost" disabled={loading || resent} onPress={() => onResend('sms')} />}
        <Button title="Change number" variant="ghost" disabled={loading} onPress={() => { setSent(null); setCode(''); setError(null); setResent(false); clearTimeout(resendTimer.current); }} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Sign in with phone" subtitle="New number? We'll create your account. No password needed.">
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ width: 92 }}>
          <Field label="Code" value={country} onChangeText={(t) => setCountry(t.startsWith('+') ? t : `+${t}`)} keyboardType="phone-pad" autoComplete="tel-country-code" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Phone number" value={number} onChangeText={setNumber} keyboardType="phone-pad" autoComplete="tel" placeholder="300 1234567" />
        </View>
      </View>
      <FormError message={error} />
      <Button title="Send code" loading={loading} disabled={phone.length < 9} onPress={onSend} />
      <Text muted style={{ textAlign: 'center' }}>Standard SMS rates may apply. Phone is optional: you can also use Google, Apple or email.</Text>
    </AuthShell>
  );
}
