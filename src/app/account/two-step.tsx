import { useReverification, useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Button, Card, Row, Screen, Text } from '@/components/ui';
import { Alert, confirmAction } from '@/lib/alert';
import { useTheme } from '@/lib/theme';

type Step = { kind: 'idle' } | { kind: 'scan'; secret: string; uri: string } | { kind: 'codes'; codes: string[] };

/**
 * Account management → Two-step verification (owner, 20 Nov 2026): a code from an authenticator app
 * (Google Authenticator, Microsoft Authenticator, Authy…) after the password. Required for the admin
 * console, agency portal and reseller center (StaffTwoStepGate). Backup codes are shown once.
 */
export default function TwoStepScreen() {
  const { user } = useUser();
  const { c } = useTheme();
  const reverify = useReverifySheet();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const opts = { onNeedsReverification: reverify.onNeedsReverification };
  const createTOTP = useReverification(() => user!.createTOTP(), opts);
  const createBackupCode = useReverification(() => user!.createBackupCode(), opts);
  const disableTOTP = useReverification(() => user!.disableTOTP(), opts);
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;
  const on = user.totpEnabled;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const msg = clerkErrorMessage(e);
      // Clerk answers this when the authenticator-app option is off in its dashboard.
      if (/not enabled on this instance/i.test(msg)) setError('Two-step verification is not switched on for Zynalive yet. Please try again later.');
      else if (!/cancel/i.test(msg)) setError(msg);
    } finally {
      setBusy(false);
    }
  };
  const start = () => run(async () => {
    const t = await createTOTP();
    if (!t?.secret || !t.uri) throw new Error('Two-step verification is not available right now. Try again later.');
    setCode('');
    setStep({ kind: 'scan', secret: t.secret, uri: t.uri });
  });
  const confirm = (value: string) => run(async () => {
    await user.verifyTOTP({ code: value });
    const b = await createBackupCode();
    await user.reload();
    setStep({ kind: 'codes', codes: b?.codes ?? [] });
  });
  const newCodes = () => run(async () => {
    const b = await createBackupCode();
    setStep({ kind: 'codes', codes: b?.codes ?? [] });
  });
  const turnOff = () => confirmAction('Turn off two-step verification?',
    'Your account will be easier to break into, and the admin console, agency portal and reseller center will stay closed until you turn it on again.',
    'Turn off', () => run(async () => {
      await disableTOTP();
      await user.reload();
      setStep({ kind: 'idle' });
      Alert.alert('Two-step verification is off');
    }));

  const header = (
    <View style={{ alignItems: 'center', gap: 6, paddingVertical: 8 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#22C55E2E' : '#2F7FE42E' }}>
        <Ionicons name={on ? 'shield-checkmark' : 'shield-outline'} size={32} color={on ? c.success : '#5AA2F0'} />
      </View>
      <Text variant="h2" style={{ marginTop: 6 }}>Two-step verification</Text>
      <Text variant="bodySmall" muted style={{ textAlign: 'center' }}>
        {on ? 'On. After your password, you also enter a code from your authenticator app.'
          : 'After your password, also enter a 6-digit code from an authenticator app. Needed for the admin console, agency portal and reseller center.'}
      </Text>
    </View>
  );

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {header}
        {step.kind === 'scan' && (
          <Card style={{ gap: 12 }}>
            <Text variant="label">1. Add Zynalive to your authenticator app</Text>
            <Button title="Open in authenticator app" variant="secondary" onPress={() => void Linking.openURL(step.uri).catch(() =>
              Alert.alert('No authenticator app found', 'Install Google Authenticator or Microsoft Authenticator, or type the key below into it.'))} />
            <Text variant="caption" muted>Or type this key into the app (time-based):</Text>
            <Text selectable variant="label" style={{ letterSpacing: 2, textAlign: 'center' }}>{step.secret.replace(/(.{4})/g, '$1 ').trim()}</Text>
            <Text variant="label">2. Enter the 6-digit code it shows</Text>
            <OtpInput value={code} onChange={setCode} onComplete={(v) => void confirm(v)} length={6} disabled={busy} error={!!error} label="Authenticator code" />
            <Button title="Turn on" onPress={() => void confirm(code)} loading={busy} disabled={code.length !== 6} />
          </Card>
        )}
        {step.kind === 'codes' && (
          <Card style={{ gap: 10 }}>
            <Text variant="label">Save your backup codes</Text>
            <Text variant="caption" muted>If you lose your phone, each code signs you in once. Write them down or save them somewhere safe; they won’t be shown again.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {step.codes.map((k) => (
                <Text key={k} selectable variant="label" style={{ width: '47%', textAlign: 'center', paddingVertical: 8, borderRadius: 10, backgroundColor: c.surfaceRaised, fontVariant: ['tabular-nums'] }}>{k}</Text>
              ))}
            </View>
            <Button title="I saved them" onPress={() => { setStep({ kind: 'idle' }); router.back(); }} />
          </Card>
        )}
        {step.kind === 'idle' && on && (
          <Card style={{ gap: 10 }}>
            <Row gap={8}><Ionicons name="checkmark-circle" size={18} color={c.success} /><Text variant="label">Authenticator app is on</Text></Row>
            <Button title="Get new backup codes" variant="secondary" onPress={() => void newCodes()} loading={busy} />
            <Button title="Turn off" variant="secondary" onPress={turnOff} disabled={busy} />
          </Card>
        )}
        {error && <Text variant="caption" color={c.danger} accessibilityRole="alert">{error}</Text>}
        <View style={{ flex: 1 }} />
        {step.kind === 'idle' && !on && <Button title="Set up authenticator app" onPress={() => void start()} loading={busy} />}
        <Text variant="caption" muted style={{ textAlign: 'center' }}>{'We never ask for these codes by message, call or chat.'}</Text>
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
