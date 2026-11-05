import { useReverification, useUser } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Button, Card, Input, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { maskEmail } from '@/lib/mask';
import { useTheme } from '@/lib/theme';

/** Account management → Email: see your sign-in email, or add one with a code (it becomes the main one). */
export default function EmailScreen() {
  const { user } = useUser();
  const { c } = useTheme();
  const reverify = useReverifySheet();
  const [step, setStep] = useState<'address' | 'code'>('address');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const createEmailAddress = useReverification((email: string) => user!.createEmailAddress({ email }), { onNeedsReverification: reverify.onNeedsReverification });
  const makePrimary = useReverification((id: string) => user!.update({ primaryEmailAddressId: id }), { onNeedsReverification: reverify.onNeedsReverification });
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;
  const primary = user.primaryEmailAddress?.emailAddress;

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await createEmailAddress(address.trim());
      await res.prepareVerification({ strategy: 'email_code' });
      setPendingId(res.id);
      setStep('code');
    } catch (e) {
      const msg = clerkErrorMessage(e);
      if (!/cancel/i.test(msg)) setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = user.emailAddresses.find((e) => e.id === pendingId);
      if (!res) throw new Error('Start again: enter your email.');
      await res.attemptVerification({ code: code.trim() });
      await makePrimary(res.id);
      await user.reload();
      Alert.alert('Email added', 'You can sign in with it now.');
      router.back();
    } catch (e) {
      const msg = clerkErrorMessage(e);
      if (!/cancel/i.test(msg)) setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {primary && (
          <Card style={{ padding: 16, gap: 6 }}>
            <Text variant="label">Your sign-in email</Text>
            <Text muted>{maskEmail(primary)} · verified</Text>
          </Card>
        )}
        <Card style={{ padding: 16, gap: 12 }}>
          <Text variant="label">{primary ? 'Use a different email' : 'Add an email'}</Text>
          {step === 'address' ? (
            <>
              <Input label="Email address" placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={address} onChangeText={setAddress} />
              <Button title="Send code" onPress={() => void send()} loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(address.trim())} />
            </>
          ) : (
            <>
              <Input label={`Code sent to ${address}`} keyboardType="number-pad" autoComplete="one-time-code" value={code} onChangeText={setCode} />
              <Button title="Confirm" onPress={() => void confirm()} loading={busy} disabled={code.trim().length < 6} />
              <Button title="Use a different email" variant="ghost" onPress={() => { setStep('address'); setCode(''); setError(null); }} />
            </>
          )}
          {error && <Text variant="caption" color={c.danger}>{error}</Text>}
        </Card>
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
