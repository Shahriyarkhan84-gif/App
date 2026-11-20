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
