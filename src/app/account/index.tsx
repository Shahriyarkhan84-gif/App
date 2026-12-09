import { useUser } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { Card, ListRow, Screen, Text } from '@/components/ui';
import { maskEmail, maskPhone } from '@/lib/mask';
import { useTheme } from '@/lib/theme';
import { useTwoStepStatus } from '@/lib/twoStep';

// One colour per row's icon tile (Figma "Account management · I", without the profile block).
const TINT = { email: '#38BDF8', phone: '#34D399', linked: '#F59E0B', password: '#5AA2F0', twoStep: '#22C55E', devices: '#64748B' };

/**
 * Settings → Account management (design I · Centered profile, without the profile, 5 Nov 2026):
 * one list of sign-in rows (each opens its own page), then the devices you're signed in on, each
 * with Sign out, then Delete account.
 */
export default function AccountScreen() {
  const { user } = useUser();
  const { c } = useTheme();
  const twoStepOn = !!useTwoStepStatus(!!user).data?.enabled;
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;

  const email = user.primaryEmailAddress?.emailAddress;
  const phone = user.phoneNumbers.find((p) => p.verification?.status === 'verified')?.phoneNumber;
  const providers = ['google', 'apple'].filter((p) => user.externalAccounts.some((a) => a.provider.replace(/^oauth_/, '') === p));

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <View style={{ gap: 8 }}>
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="at" tint={TINT.email} label="Email" value={email ? maskEmail(email) : 'Add'} valueColor={email ? undefined : c.primary} onPress={() => router.push('/account/email')} />
            <ListRow icon="call-outline" tint={TINT.phone} label="Phone number" value={phone ? maskPhone(phone) : 'Add'} valueColor={phone ? undefined : c.primary} onPress={() => router.push('/account/phone')} />
            <ListRow icon="logo-google" tint={TINT.linked} label="Google & Apple"
              value={providers.length ? providers.map((p) => (p === 'google' ? 'Google connected' : 'Apple connected')).join(' · ') : 'Connect'}
              valueColor={providers.length ? undefined : c.primary} onPress={() => router.push('/account/linked')} />
            <ListRow icon="key-outline" tint={TINT.password} label="Password" value={user.passwordEnabled ? 'Change' : 'Set'}
              valueColor={user.passwordEnabled ? undefined : c.primary} onPress={() => router.push('/account/password')} />
            <ListRow icon="shield-checkmark-outline" tint={TINT.twoStep} label="Two-step verification" value={twoStepOn ? 'On' : 'Off'}
              valueColor={twoStepOn ? c.success : c.primary} onPress={() => router.push('/account/two-step')} />
            <ListRow icon="phone-portrait-outline" tint={TINT.devices} label="Device manager" onPress={() => router.push('/account/devices')} last />
          </Card>
          <Text variant="caption" muted style={{ marginLeft: 4 }}>Two ways to sign in keep you safe if you lose one. We never ask for codes or passwords by message.</Text>
        </View>

        <Pressable onPress={() => router.push('/delete-account')} accessibilityRole="button" style={{ alignSelf: 'center', padding: 12 }}>
          <Text color={c.danger} style={{ fontWeight: '700' }}>Delete account</Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}
