import { useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { StateView } from '@/components/StateView';
import { Button, Input, Screen, Text } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useStaffAuthSession } from '@/lib/staffAuth';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { twoStep, useTwoStepStatus } from '@/lib/twoStep';

/**
 * Staff screens (admin console, agency portal, reseller center) open only for accounts with a
 * password AND two-step verification (owner, 20 Nov 2026), and only after this sign-in entered a
 * code from the authenticator app (checked by our server, valid 12 hours; owner, 10 Dec 2026).
 * The database checks the same thing once the owner switches on `staff_two_step`.
 *
 * A Supabase-Auth staff account (28 Dec 2026) has no Clerk user, so `useUser()` alone can't tell
 * whether this sign-in is a staff portal account at all -- also check staffAuthClient's own session.
 */
export function StaffTwoStepGate({ portal, children }: { portal: string; children: ReactNode }) {
  const { user, isLoaded: clerkLoaded } = useUser();
  const { session, isLoaded: staffAuthLoaded } = useStaffAuthSession();
  const signedIn = !!user || !!session;
  const status = useTwoStepStatus(signedIn);
  const { c } = useTheme();
  if (!clerkLoaded || !staffAuthLoaded) return <Screen edges={['bottom']}><View /></Screen>;
  if (!signedIn) return <>{children}</>;
  if (!status.data) {
    return <Screen edges={['bottom']}><StateView state={status.error ? { kind: 'error', error: status.error, onRetry: status.reload } : { kind: 'loading' }} /></Screen>;
  }
  // A Supabase-Auth account's password is set by whoever created it (admin-reset-password), not here.
  const needPassword = !!user && !user.passwordEnabled;
  const { enabled, verified } = status.data;
  if (!needPassword && enabled && verified) return <>{children}</>;
  if (!needPassword && enabled) return <EnterCode portal={portal} onDone={status.reload} />;
  return (
    <Screen edges={['bottom']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2F7FE42E' }}>
          <Ionicons name="shield-half-outline" size={32} color="#5AA2F0" />
        </View>
        <Text variant="h2" style={{ textAlign: 'center' }}>Secure your account first</Text>
        <Text muted style={{ textAlign: 'center' }}>
          The {portal} needs a password and two-step verification (a code from an authenticator app) on your account.
        </Text>
        <View style={{ gap: 6, alignSelf: 'stretch' }}>
          <Step done={!needPassword} label="Password" c={c} />
          <Step done={enabled} label="Two-step verification" c={c} />
        </View>
        <Button title={needPassword ? 'Create a password' : 'Set up two-step verification'} style={{ alignSelf: 'stretch' }}
          onPress={() => router.push(needPassword ? '/account/password' : '/account/two-step')} />
      </View>
    </Screen>
  );
}

/** The sign-in step: a code from the authenticator app (or a backup code) opens the portal. */
function EnterCode({ portal, onDone }: { portal: string; onDone: () => void }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (code.trim().length < 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await twoStep.verify(supabase, code);
      onDone();
    } catch (e) {
      setError(friendlyError(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen edges={['bottom']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2F7FE42E' }}>
          <Ionicons name="shield-checkmark-outline" size={32} color="#5AA2F0" />
        </View>
        <Text variant="h2" style={{ textAlign: 'center' }}>Enter your code</Text>
        <Text muted style={{ textAlign: 'center' }}>
          To open the {portal}, enter the 6-digit code from your authenticator app, or one of your backup codes.
        </Text>
        <Input value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} placeholder="123456" maxLength={9}
          accessibilityLabel="Authenticator code" onSubmitEditing={() => void submit()} style={{ alignSelf: 'stretch', textAlign: 'center', letterSpacing: 4 }} />
        {error && <Text variant="caption" color={c.danger} accessibilityRole="alert">{error}</Text>}
        <Button title="Continue" style={{ alignSelf: 'stretch' }} onPress={() => void submit()} loading={busy} disabled={code.trim().length < 6} />
        <Text variant="caption" muted style={{ textAlign: 'center' }}>We never ask for these codes by message, call or chat.</Text>
      </View>
    </Screen>
  );
}

function Step({ done, label, c }: { done: boolean; label: string; c: ReturnType<typeof useTheme>['c'] }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={done ? c.success : c.textFaint} />
      <Text color={done ? c.success : undefined}>{label}</Text>
    </View>
  );
}

/**
 * Security status for staff (agency owners/managers/agents, resellers, admins): password and
 * two-step verification, each with a button to set it up or manage it. Shown on the Me page in
 * the app (staff open their portals on the website, so the gate alone never reaches them there)
 * and at the top of the agency portal and reseller center.
 */
/** Shown only while the password or two-step is missing; hidden once both are on (owner, 21 Nov 2026). */
export function StaffSecurityCard({ role }: { role: string }) {
  const { user } = useUser();
  const { c } = useTheme();
  const status = useTwoStepStatus(!!user);
  if (!user || !status.data) return null;
  const twoStepOn = status.data.enabled;
  const done = user.passwordEnabled && twoStepOn;
  if (done) return null;
  return (
    <View style={{ padding: 14, borderRadius: 14, gap: 10, borderWidth: 1, borderColor: done ? c.success : c.warning, backgroundColor: c.glassFill }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={done ? 'shield-checkmark' : 'shield-half-outline'} size={20} color={done ? c.success : c.warning} />
        <Text variant="label" style={{ flexShrink: 1 }}>{done ? `${role} account secured` : `Secure your ${role.toLowerCase()} account`}</Text>
      </View>
      {!done && <Text variant="caption" muted>Your {role.toLowerCase()} tools need a password and two-step verification (a code from an authenticator app).</Text>}
      <SecurityRow done={user.passwordEnabled} label="Password" action={user.passwordEnabled ? 'Change' : 'Create'} onPress={() => router.push('/account/password')} c={c} />
      <SecurityRow done={twoStepOn} label="Two-step verification" action={twoStepOn ? 'Manage' : 'Set up'} onPress={() => router.push('/account/two-step')} c={c} />
    </View>
  );
}

function SecurityRow({ done, label, action, onPress, c }: { done: boolean; label: string; action: string; onPress: () => void; c: ReturnType<typeof useTheme>['c'] }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={done ? c.success : c.textFaint} />
      <Text style={{ flex: 1 }}>{label}</Text>
      <Button title={action} size="sm" variant={done ? 'secondary' : 'primary'} onPress={onPress} />
    </View>
  );
}
