import { useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Button, Screen, Text } from '@/components/ui';
import { useTheme } from '@/lib/theme';

/**
 * Staff screens (admin console, agency portal, reseller center) open only for accounts with a
 * password AND two-step verification (owner, 20 Nov 2026). The database checks the same thing
 * once the owner switches on `staff_two_step` (migration 20261120010000).
 */
export function StaffTwoStepGate({ portal, children }: { portal: string; children: ReactNode }) {
  const { user, isLoaded } = useUser();
  const { c } = useTheme();
  if (!isLoaded) return <Screen edges={['bottom']}><View /></Screen>;
  if (!user || (user.passwordEnabled && user.twoFactorEnabled)) return <>{children}</>;
  const needPassword = !user.passwordEnabled;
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
          <Step done={user.twoFactorEnabled} label="Two-step verification" c={c} />
        </View>
        <Button title={needPassword ? 'Create a password' : 'Set up two-step verification'} style={{ alignSelf: 'stretch' }}
          onPress={() => router.push(needPassword ? '/account/password' : '/account/two-step')} />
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
/** `hideWhenSecured`: show the card only while the password or two-step is missing (agency center, owner 21 Nov 2026). */
export function StaffSecurityCard({ role, hideWhenSecured }: { role: string; hideWhenSecured?: boolean }) {
  const { user } = useUser();
  const { c } = useTheme();
  if (!user) return null;
  const done = user.passwordEnabled && user.twoFactorEnabled;
  if (done && hideWhenSecured) return null;
  return (
    <View style={{ padding: 14, borderRadius: 14, gap: 10, borderWidth: 1, borderColor: done ? c.success : c.warning, backgroundColor: c.glassFill }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={done ? 'shield-checkmark' : 'shield-half-outline'} size={20} color={done ? c.success : c.warning} />
        <Text variant="label" style={{ flexShrink: 1 }}>{done ? `${role} account secured` : `Secure your ${role.toLowerCase()} account`}</Text>
      </View>
      {!done && <Text variant="caption" muted>Your {role.toLowerCase()} tools need a password and two-step verification (a code from an authenticator app).</Text>}
      <SecurityRow done={user.passwordEnabled} label="Password" action={user.passwordEnabled ? 'Change' : 'Create'} onPress={() => router.push('/account/password')} c={c} />
      <SecurityRow done={user.twoFactorEnabled} label="Two-step verification" action={user.twoFactorEnabled ? 'Manage' : 'Set up'} onPress={() => router.push('/account/two-step')} c={c} />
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
