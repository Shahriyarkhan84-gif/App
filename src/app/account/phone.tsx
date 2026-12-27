import { useReverification, useUser } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Button, Card, Input, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { maskPhone } from '@/lib/mask';
import { toE164 } from '@/lib/phone';
import { useTheme } from '@/lib/theme';

/** Account management → Phone number: see it, or add one with an SMS code. */
export default function PhoneScreen() {
  const { user } = useUser();
  const { c } = useTheme();
  const reverify = useReverifySheet();
  const [step, setStep] = useState<'number' | 'code'>('number');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const createPhoneNumber = useReverification((phoneNumber: string) => user!.createPhoneNumber({ phoneNumber }), { onNeedsReverification: reverify.onNeedsReverification });
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;
  const verified = user.phoneNumbers.find((p) => p.verification?.status === 'verified');

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      // Pakistani numbers are typed many ways ("0300…", "300…", "+92 0300…"): normalize to the
      // E.164 Clerk needs, the same as sign-up (src/lib/phone.ts) -- this screen used to send
      // whatever was typed as-is, so most of those forms failed here even though sign-up accepts them.
      const res = await createPhoneNumber(toE164('+92', phone));
      await res.prepareVerification();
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
      const res = user.phoneNumbers.find((p) => p.id === pendingId);
      if (!res) throw new Error('Start again: enter your number.');
      await res.attemptVerification({ code: code.trim() });
      await user.reload();
      Alert.alert('Phone added', 'You can now sign in with this number too.');
      router.back();
    } catch (e) {
      setError(clerkErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {verified ? (
          <Card style={{ padding: 16, gap: 6 }}>
            <Text variant="label">Your phone number</Text>
            <Text muted>{maskPhone(verified.phoneNumber)} · verified</Text>
          </Card>
        ) : (
          <Card style={{ padding: 16, gap: 12 }}>
            {step === 'number' ? (
              <>
                <Input label="Phone number (with country code)" placeholder="+92 300 1234567" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} />
                <Button title="Send code" onPress={() => void send()} loading={busy} disabled={phone.trim().length < 8} />
              </>
            ) : (
              <>
                <Input label={`Code sent to ${toE164('+92', phone)}`} keyboardType="number-pad" autoComplete="sms-otp" value={code} onChangeText={setCode} />
                <Button title="Confirm" onPress={() => void confirm()} loading={busy} disabled={code.trim().length < 4} />
                <Button title="Use a different number" variant="ghost" onPress={() => { setStep('number'); setCode(''); setError(null); }} />
              </>
            )}
            {error && <Text variant="caption" color={c.danger}>{error}</Text>}
          </Card>
        )}
        <Text variant="caption" muted>A phone number is another way into your account if you lose your email or Google sign-in.</Text>
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
