import { useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { Card, ListRow, Row, Screen, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { maskEmail, maskPhone } from '@/lib/mask';
import { useProfile } from '@/lib/profile';
import { useTheme } from '@/lib/theme';

/**
 * Settings → Account management: a short list; each sign-in method opens its own page
 * (account/email, account/phone, account/linked, account/password), plus account deletion.
 */
export default function AccountScreen() {
  const { user } = useUser();
  const { profile } = useProfile();
  const { c } = useTheme();
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;

  const email = user.primaryEmailAddress?.emailAddress;
  const phone = user.phoneNumbers.find((p) => p.verification?.status === 'verified')?.phoneNumber;
  const providers = ['google', 'apple'].filter((p) => user.externalAccounts.some((a) => a.provider.replace(/^oauth_/, '') === p));
  const sectionTitle = (t: string) => <Text variant="caption" muted style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>{t}</Text>;

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        {profile && <Text variant="caption" faint>ID {profile.user_number}{user.createdAt ? ` · member since ${new Date(user.createdAt).toLocaleDateString()}` : ''}</Text>}

        <View style={{ gap: 8 }}>
          {sectionTitle('Sign-in methods')}
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="mail-outline" label="Email" value={email ? maskEmail(email) : 'Add'} onPress={() => router.push('/account/email')} />
            <ListRow icon="phone-portrait-outline" label="Phone number" value={phone ? maskPhone(phone) : 'Add'} onPress={() => router.push('/account/phone')} />
            <ListRow icon="logo-google" label="Google & Apple" value={providers.length ? providers.map((p) => (p === 'google' ? 'Google' : 'Apple')).join(' · ') : 'Connect'} onPress={() => router.push('/account/linked')} />
            <ListRow icon="key-outline" label="Password" value={user.passwordEnabled ? 'Set' : 'Not set'} onPress={() => router.push('/account/password')} last />
          </Card>
        </View>

        <Card style={{ padding: 16, gap: 8 }}>
          <Row gap={8}><Ionicons name="shield-checkmark-outline" size={18} color={c.primary} /><Text variant="h3">Keep your account safe</Text></Row>
          <Text variant="caption" muted>• Connect more than one way to sign in (Google, Apple, phone). If you lose one, you can still get in.</Text>
          <Text variant="caption" muted>• {`${brand.name} will never ask for your password or codes by message, WhatsApp or phone.`}</Text>
          <Text variant="caption" muted>• Changing your password signs out every other device.</Text>
        </Card>

        <View style={{ gap: 8 }}>
          {sectionTitle('Account ownership')}
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="trash-outline" label="Delete account" color={c.danger} onPress={() => router.push('/delete-account')} last />
          </Card>
          <Text variant="caption" muted>
            {`This account and everything in it belong to you. Deleting it is permanent: your profile, messages, followers and frames are removed and can't be brought back. Withdraw any beans first, because unwithdrawn earnings are lost.`}
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
