import { isClerkAPIResponseError, useClerk, useSignIn, useSignUp } from '@clerk/clerk-expo';
import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, rememberAuthMethod, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { Button, Text } from '@/components/ui';
import { toE164 } from '@/lib/phone';
import { usePortalHost } from '@/lib/usePortalHost';

// Most Zynalive users are in Pakistan; the code can be changed for any country.
const DEFAULT_COUNTRY = '+92';

/**
 * Sign in or sign up with a phone number and an SMS code (owner, 20 Nov 2026: "user can sign up
 * with number but not required"). Phone is one more way in, never a required field. A known number
 * signs in; a new one creates the account (Clerk may then ask for anything else it requires on
 * /complete-sign-up). Needs phone sign-in turned on in Clerk (User & authentication → Phone).
 * Clerk sends and checks the codes again since 10 Dec 2026 (owner: "Clerk for sign up and sign in",
 * Clerk SMS plus email and Google); the Didit `phone-otp` function is no longer used by the app.
 */
export default function PhoneScreenGate() {
  const portal = usePortalHost();
  // Staff portals sign in with email and password only.
  if (portal) return <Redirect href="/sign-in" />;
  return <PhoneScreen />;
}

function PhoneScreen() {
  const { signIn, setActive: setSignInActive, isLoaded: signInLoaded } = useSignIn();
  const { signUp, setActive: setSignUpActive, isLoaded: signUpLoaded } = useSignUp();
  const clerk = useClerk();
  useRedirectWhenSignedIn();
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  // Which flow the code belongs to: an existing account (sign-in) or a new one (sign-up).
  const [mode, setMode] = useState<'signIn' | 'signUp' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const resendTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resendTimer.current), []);
  const phone = toE164(country, number);

  const run = async (fn: () => Promise<void>) => {
    if (!signInLoaded || !signUpLoaded) return;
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

  const sendSignInCode = async () => {
    const factor = signIn!.supportedFirstFactors?.find((f) => f.strategy === 'phone_code');
    if (!factor || !('phoneNumberId' in factor)) throw new Error('Phone codes are not turned on for this account. Use Google, Apple or email instead.');
    await signIn!.prepareFirstFactor({ strategy: 'phone_code', phoneNumberId: factor.phoneNumberId });
  };

  const onSend = () =>
    run(async () => {
      try {
        await signIn!.create({ identifier: phone });
        await sendSignInCode();
        setMode('signIn');
      } catch (err) {
        // No account with this number yet: create one with it.
        const notFound = isClerkAPIResponseError(err) && err.errors.some((e) => e.code === 'form_identifier_not_found');
        if (!notFound) throw err;
        await signUp!.create({ phoneNumber: phone });
        await signUp!.preparePhoneNumberVerification({ strategy: 'phone_code' });
        setMode('signUp');
      }
    });

  const finish = async (sessionId: string | null, set: (p: { session: string | null }) => Promise<void>) => {
    await set({ session: sessionId });
    void rememberAuthMethod('phone');
    if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
    router.replace('/');
  };

  // `entered` comes from the code boxes' auto-submit, before the `code` state has updated.
  const onVerify = (entered?: string) =>
    run(async () => {
      const value = (entered ?? code).trim();
      if (mode === 'signIn') {
        const attempt = await signIn!.attemptFirstFactor({ strategy: 'phone_code', code: value });
        if (attempt.status === 'complete') return finish(attempt.createdSessionId, setSignInActive!);
        if (attempt.status === 'needs_second_factor') return setError('This account also needs its two-step code. Please sign in with email and password.');
        return setError('Verification incomplete. Please try again.');
      }
      const attempt = await signUp!.attemptPhoneNumberVerification({ code: value });
      if (attempt.status === 'complete') return finish(attempt.createdSessionId, setSignUpActive!);
      // Clerk wants more (e.g. a username or email): collect it there. replace: Back must not return here.
      if (attempt.status === 'missing_requirements') return router.replace('/complete-sign-up');
      setError('Verification incomplete. Please try again.');
    });

  const onResend = () =>
    run(async () => {
      if (mode === 'signIn') await sendSignInCode();
      else await signUp!.preparePhoneNumberVerification({ strategy: 'phone_code' });
      setResent(true);
      clearTimeout(resendTimer.current);
      resendTimer.current = setTimeout(() => setResent(false), 30000);
    });

  if (mode) {
    return (
      <AuthShell title="Enter the code" subtitle={`We sent a 6-digit code by SMS to ${phone}.`}>
        <OtpInput value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void onVerify(v)} error={!!error} disabled={loading} />
        <FormError message={error} />
        <Button title="Verify & continue" loading={loading} disabled={code.length < 6} onPress={() => void onVerify()} />
        <Button title={resent ? 'Code sent again' : 'Resend code'} variant="ghost" disabled={loading || resent} onPress={onResend} />
        <Button title="Change number" variant="ghost" disabled={loading} onPress={() => { setMode(null); setCode(''); setError(null); setResent(false); clearTimeout(resendTimer.current); }} />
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
