import { useUser } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { Avatar, Card, ListRow, Row, Screen, Text } from '@/components/ui';
import { maskEmail, maskPhone } from '@/lib/mask';
import { useProfile } from '@/lib/profile';
import type { AppRole } from '@/lib/types';
import { useTheme } from '@/lib/theme';

const STAFF_ROLE: Partial<Record<AppRole, string>> = {
  OWNER_ADMIN: 'Owner admin', SUPER_ADMIN: 'Super admin', AGENCY_ADMIN: 'Agency admin', AGENCY_MEMBER: 'Agency member',
};
// Figma "Account management · D Simple list": one colour per row's icon tile.
const TINT = { email: '#38BDF8', phone: '#34D399', linked: '#F59E0B', password: '#A78BFA' };

/**
 * Settings → Account management (design D · Simple list, 5 Nov 2026): who you are on top, then plain
 * rows grouped into Sign in and Security; each row opens its own page (account/email, account/phone,
 * account/linked, account/password). Delete account sits apart at the bottom.
 */
export default function AccountScreen() {
  const { user } = useUser();
  const { profile } = useProfile();
  const { c } = useTheme();
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;

  const email = user.primaryEmailAddress?.emailAddress;
  const phone = user.phoneNumbers.find((p) => p.verification?.status === 'verified')?.phoneNumber;
  const providers = ['google', 'apple'].filter((p) => user.externalAccounts.some((a) => a.provider.replace(/^oauth_/, '') === p));
  const name = profile?.display_name ?? user.fullName ?? user.username ?? 'You';
  const role = profile ? STAFF_ROLE[profile.role] : undefined;
  const sectionTitle = (t: string) => <Text variant="caption" faint style={{ textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: '700', marginLeft: 4 }}>{t}</Text>;

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Row gap={14}>
          <Avatar uri={profile?.avatar_url ?? user.imageUrl} name={name} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="h3" numberOfLines={1}>{name}</Text>
            <Text variant="caption" muted numberOfLines={1}>
              {[profile && `ID ${profile.user_number}`, role].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Row>

        <View style={{ gap: 8 }}>
          {sectionTitle('Sign in')}
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="at" tint={TINT.email} label="Email" value={email ? maskEmail(email) : 'Add'} valueColor={email ? undefined : c.primary} onPress={() => router.push('/account/email')} />
            <ListRow icon="call-outline" tint={TINT.phone} label="Phone number" value={phone ? maskPhone(phone) : 'Add'} valueColor={phone ? undefined : c.primary} onPress={() => router.push('/account/phone')} last />
          </Card>
        </View>

        <View style={{ gap: 8 }}>
          {sectionTitle('Security')}
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="logo-google" tint={TINT.linked} label="Google & Apple"
              value={providers.length ? providers.map((p) => (p === 'google' ? 'Google ✓' : 'Apple ✓')).join(' · ') : 'Connect'}
              valueColor={providers.length ? undefined : c.primary} onPress={() => router.push('/account/linked')} />
            <ListRow icon="key-outline" tint={TINT.password} label="Password" value={user.passwordEnabled ? 'Change' : 'Set'}
              valueColor={user.passwordEnabled ? undefined : c.primary} onPress={() => router.push('/account/password')} last />
          </Card>
          <Text variant="caption" muted style={{ marginLeft: 4 }}>Two ways to sign in keep you safe if you lose one. We never ask for codes or passwords by message.</Text>
        </View>

        <View style={{ gap: 8 }}>
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="trash-outline" label="Delete account" color={c.danger} onPress={() => router.push('/delete-account')} last />
          </Card>
          <Text variant="caption" muted style={{ marginLeft: 4 }}>
            {`Deleting is permanent: your profile, messages, followers and frames can't be brought back. Withdraw any beans first.`}
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
