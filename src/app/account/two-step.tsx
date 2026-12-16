import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';

import { OtpInput } from '@/components/OtpInput';
import { StateView } from '@/components/StateView';
import { Button, Card, Input, Row, Screen, Text } from '@/components/ui';
import { Alert, confirmAction } from '@/lib/alert';
import { friendlyError } from '@/lib/errors';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { twoStep, useTwoStepStatus } from '@/lib/twoStep';

type Step = { kind: 'idle' } | { kind: 'scan'; secret: string; uri: string } | { kind: 'codes'; codes: string[] }
  | { kind: 'code'; then: 'off' | 'newCodes' };

/**
 * Account management → Two-step verification (owner, 20 Nov 2026): a code from an authenticator app
 * (Google Authenticator, Microsoft Authenticator, Authy…) after the password. Required for the admin
 * console, agency portal and reseller center (StaffTwoStepGate). Backup codes are shown once.
 * Since 10 Dec 2026 the codes are checked by our own server (src/lib/twoStep.ts), not Clerk.
 */
export default function TwoStepScreen() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const status = useTwoStepStatus();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!status.data) {
    return <Screen edges={['bottom']}><StateView state={status.error ? { kind: 'error', error: status.error, onRetry: status.reload } : { kind: 'loading' }} /></Screen>;
  }
  const on = status.data.enabled;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(friendlyError(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const start = () => run(async () => {
    const t = await twoStep.begin(supabase);
    setCode('');
    setStep({ kind: 'scan', secret: t.secret, uri: t.uri });
  });
  const confirm = (value: string) => run(async () => {
    const codes = await twoStep.confirm(supabase, value);
    status.reload();
    setStep({ kind: 'codes', codes });
  });
  const askCode = (then: 'off' | 'newCodes') => { setCode(''); setError(null); setStep({ kind: 'code', then }); };
  const withCode = (value: string, then: 'off' | 'newCodes') => {
    if (then === 'newCodes') {
      void run(async () => setStep({ kind: 'codes', codes: await twoStep.newBackupCodes(supabase, value) }));
      return;
    }
    confirmAction('Turn off two-step verification?',
      'Your account will be easier to break into, and the admin console, agency portal and reseller center will stay closed until you turn it on again.',
      'Turn off', () => run(async () => {
        await twoStep.disable(supabase, value);
        status.reload();
        setStep({ kind: 'idle' });
        Alert.alert('Two-step verification is off');
      }));
  };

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
                <Text key={k} selectable variant="label" style={{ width: '47%', textAlign: 'center', paddingVertical: 8, borderRadius: 14, backgroundColor: c.surfaceRaised, fontVariant: ['tabular-nums'] }}>{k}</Text>
              ))}
            </View>
            <Button title="I saved them" onPress={() => { setStep({ kind: 'idle' }); if (router.canGoBack()) router.back(); }} />
          </Card>
        )}
        {step.kind === 'code' && (
          <Card style={{ gap: 12 }}>
            <Text variant="label">{step.then === 'off' ? 'Enter a code to turn it off' : 'Enter a code to get new backup codes'}</Text>
            <Text variant="caption" muted>The 6-digit code from your authenticator app{step.then === 'off' ? ', or one of your backup codes' : ''}.</Text>
            <Input value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} placeholder="123456"
              accessibilityLabel="Authenticator code" maxLength={9} onSubmitEditing={() => withCode(code, step.then)} />
            <Button title="Continue" onPress={() => withCode(code, step.then)} loading={busy} disabled={code.trim().length < 6} />
            <Button title="Cancel" variant="secondary" onPress={() => { setStep({ kind: 'idle' }); setError(null); }} />
          </Card>
        )}
        {step.kind === 'idle' && on && (
          <Card style={{ gap: 10 }}>
            <Row gap={8}><Ionicons name="checkmark-circle" size={18} color={c.success} /><Text variant="label">Authenticator app is on</Text></Row>
            <Button title="Get new backup codes" variant="secondary" onPress={() => askCode('newCodes')} />
            <Button title="Turn off" variant="secondary" onPress={() => askCode('off')} />
          </Card>
        )}
        {error && <Text variant="caption" color={c.danger} accessibilityRole="alert">{error}</Text>}
        <View style={{ flex: 1 }} />
        {step.kind === 'idle' && !on && <Button title="Set up authenticator app" onPress={() => void start()} loading={busy} />}
        <Text variant="caption" muted style={{ textAlign: 'center' }}>{'We never ask for these codes by message, call or chat.'}</Text>
      </ScrollView>
    </Screen>
  );
}
