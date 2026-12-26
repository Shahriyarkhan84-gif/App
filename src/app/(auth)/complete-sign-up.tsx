import { useClerk, useSignUp } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { brand } from '@/lib/brand';
import { AuthShell, clerkErrorMessage, Field, FormError, pendingTaskMessage, useRedirectWhenSignedIn } from '@/components/AuthForm';
import { StateView } from '@/components/StateView';
import { OtpInput } from '@/components/OtpInput';
import { Button, Text } from '@/components/ui';
import { useTheme } from '@/lib/theme';
import { toE164 } from '@/lib/phone';

type Step = 'details' | 'phone' | 'phone_code' | 'email_code';

/**
 * Finishes a sign-up Clerk left at `missing_requirements`: Google/Apple (and the
 * email form) only supply some of the fields the Clerk instance requires, e.g.
 * username, phone number or password. Asks for exactly what's missing — name/username/
 * password on one screen, then phone number (skippable) on its own screen — verifies
 * the phone or email by code if needed, then activates the session.
 */
export default function CompleteSignUpScreen() {
  const { c } = useTheme();
  const { signUp, setActive, isLoaded } = useSignUp();
  const clerk = useClerk();
  useRedirectWhenSignedIn();
  const [step, setStep] = useState<Step>('details');
  const [values, setValues] = useState({ username: '', firstName: '', lastName: '', phoneNumber: '', password: '' });
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const missing = signUp?.missingFields ?? [];
  const needs = {
    username: missing.includes('username'),
    firstName: missing.includes('first_name'),
    lastName: missing.includes('last_name'),
    // Also when a phone was saved but never verified: the user must be able to correct it.
    phoneNumber: missing.includes('phone_number') || (signUp?.unverifiedFields ?? []).includes('phone_number'),
    password: missing.includes('password'),
  };
  const hasDetailNeeds = needs.username || needs.firstName || needs.lastName || needs.password;

  // Nothing to finish (opened directly, or the sign-up expired): back to the start.
  // 'complete' is left alone: advance() is already taking the user home.
  useEffect(() => {
    const status = signUp?.status;
    if (isLoaded && status !== 'missing_requirements' && status !== 'complete') router.replace('/welcome');
  }, [isLoaded, signUp?.status]);

  // Google/Apple sign-up can leave only the phone number missing — start there instead
  // of showing an empty "details" screen first. Derived at render time (not an effect):
  // once `step` is explicitly set elsewhere (onSaveDetails, onSkipPhone, …) it takes over.
  const effectiveStep: Step = step === 'details' && !hasDetailNeeds && needs.phoneNumber ? 'phone' : step;

  /** Moves to whatever Clerk still needs after an update/verification. */
  const advance = async () => {
    const s = clerk.client?.signUp ?? signUp!;
    if (s.status === 'complete') {
      await setActive!({ session: s.createdSessionId });
      if (clerk.session?.currentTask) return setError(pendingTaskMessage(clerk.session.currentTask));
      router.replace('/');
    } else if (s.unverifiedFields.includes('phone_number')) {
      await s.preparePhoneNumberVerification({ strategy: 'phone_code' });
      setCode('');
      setStep('phone_code');
    } else if (s.unverifiedFields.includes('email_address')) {
      await s.prepareEmailAddressVerification({ strategy: 'email_code' });
      setCode('');
      setStep('email_code');
    } else if (s.missingFields.includes('phone_number')) {
      // Skipped, but this Clerk instance still requires a phone number — send them back
      // to that screen with a clear reason rather than a generic "still needed" message.
      setStep('phone');
      setError('A phone number is still required to finish creating your account.');
    } else {
      setStep('details');
      setError(`Still needed: ${s.missingFields.join(', ').replace(/_/g, ' ')}.`);
    }
  };

  const run = async (fn: () => Promise<void>) => {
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

  const onSaveDetails = () =>
    run(async () => {
      const keys = (Object.keys(needs) as (keyof typeof needs)[]).filter((k) => needs[k] && k !== 'phoneNumber');
      if (keys.length > 0) await signUp!.update(Object.fromEntries(keys.map((k) => [k, values[k].trim()])));
      const s = clerk.client?.signUp ?? signUp!;
      if (s.missingFields.includes('phone_number') || s.unverifiedFields.includes('phone_number')) setStep('phone');
      else await advance();
    });

  const onSavePhone = () =>
    run(async () => {
      await signUp!.update({ phoneNumber: normalizePhone(values.phoneNumber) });
      await advance();
    });

  // Phone is asked for again later (e.g. before a withdrawal) — it doesn't have to be set now.
  const onSkipPhone = () => run(async () => { await advance(); });

  const [resent, setResent] = useState(false);
  const onResend = () =>
    run(async () => {
      if (step === 'phone_code') await signUp!.preparePhoneNumberVerification({ strategy: 'phone_code' });
      else await signUp!.prepareEmailAddressVerification({ strategy: 'email_code' });
      setResent(true);
    });

  // `entered` comes from the code boxes' auto-submit, before the `code` state has updated.
  const onVerify = (entered?: string) =>
    run(async () => {
      const value = (entered ?? code).trim();
      if (step === 'phone_code') await signUp!.attemptPhoneNumberVerification({ code: value });
      else await signUp!.attemptEmailAddressVerification({ code: value });
      await advance();
    });

  if (!isLoaded || signUp?.status !== 'missing_requirements') {
    // A message (e.g. Clerk holding the session on an extra step) must show instead of a spinner.
    return error ? <AuthShell title="Almost there" subtitle={error}><Button title="Back to start" variant="ghost" onPress={() => router.replace('/welcome')} /></AuthShell> : <StateView state={{ kind: 'loading' }} />;
  }

  if (effectiveStep === 'phone_code' || effectiveStep === 'email_code') {
    const target = effectiveStep === 'phone_code' ? (values.phoneNumber && normalizePhone(values.phoneNumber)) || 'your phone' : signUp.emailAddress ?? 'your email';
    return (
      <AuthShell title={step === 'phone_code' ? 'Check your messages' : 'Check your email'} subtitle={`We sent a 6-digit code to ${target}.`}>
        <OtpInput value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void onVerify(v)} error={!!error} disabled={loading} />
        <FormError message={error} />
        <Button title="Verify & continue" loading={loading} disabled={code.trim().length < 6} onPress={() => void onVerify()} />
        <Button title={resent ? 'Code sent again' : 'Resend code'} variant="ghost" disabled={loading || resent} onPress={onResend} />
        <Button title="Change details" variant="ghost" onPress={() => { setResent(false); setStep('details'); }} />
      </AuthShell>
    );
  }

  const set = (k: keyof typeof values) => (v: string) => setValues((prev) => ({ ...prev, [k]: v }));

  if (effectiveStep === 'phone') {
    return (
      <AuthShell title="Add your phone number" subtitle="You can skip this for now and add it later from your account.">
        <Field label="Phone number" value={values.phoneNumber} onChangeText={set('phoneNumber')} keyboardType="phone-pad" autoComplete="tel" placeholder="+92 300 1234567" autoFocus />
        <FormError message={error} />
        <Button title="Continue" loading={loading} disabled={!values.phoneNumber.trim()} onPress={onSavePhone} />
        <Button title="Skip for now" variant="ghost" loading={loading} onPress={onSkipPhone} />
      </AuthShell>
    );
  }

  // Usernames follow the Clerk rule (8–20 characters), checked here so the user isn't surprised later.
  const usernameOk = !needs.username || (values.username.trim().length >= 8 && values.username.trim().length <= 20);
  const detailKeys: (keyof typeof needs)[] = ['firstName', 'lastName', 'username', 'password'];
  const ready = usernameOk && detailKeys.every((k) => !needs[k] || values[k].trim().length > 0);

  return (
    <AuthShell title="Finish your profile" subtitle={`Just a few more details to create your ${brand.name} account.`}>
      {needs.firstName && <Field label="First name" value={values.firstName} onChangeText={set('firstName')} autoCapitalize="words" autoComplete="given-name" />}
      {needs.lastName && <Field label="Last name" value={values.lastName} onChangeText={set('lastName')} autoCapitalize="words" autoComplete="family-name" />}
      {needs.username && <Field label="Username" value={values.username} onChangeText={set('username')} autoComplete="username" placeholder="8–20 characters" />}
      {needs.username && values.username.trim().length > 0 && !usernameOk && (
        <Text variant="caption" color={c.danger}>Usernames are 8–20 characters ({values.username.trim().length} now).</Text>
      )}
      {needs.password && <Field label="Password" value={values.password} onChangeText={set('password')} secureTextEntry autoComplete="new-password" />}
      <FormError message={error} />
      <Button title="Continue" loading={loading} disabled={!ready} onPress={onSaveDetails} />
    </AuthShell>
  );
}

/** Pakistani numbers are typed many ways (0300…, 300…, +92 0300…); Clerk needs E.164 (+923001234567). */
function normalizePhone(raw: string): string {
  return toE164('+92', raw);
}
