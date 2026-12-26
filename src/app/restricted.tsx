import { useClerk } from '@clerk/clerk-expo';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { useProfile } from '@/lib/profile';
import { useTheme } from '@/lib/theme';

/**
 * Shown instead of the app to a banned account. Not reactive to being unbanned mid-session:
 * the account must sign in again, which re-reads status from ensure_profile.
 */
export default function RestrictedScreen() {
  const { profile } = useProfile();
  const { signOut } = useClerk();
  const { c } = useTheme();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flex: 1, padding: 20, justifyContent: 'center', gap: 16 }}>
        <Card style={{ gap: 12, padding: 20 }}>
          <Text variant="h2">Account suspended</Text>
          <Text muted>
            Your {brand.name} account has been suspended for violating our community guidelines. You can&apos;t use the app
            while it&apos;s suspended.
          </Text>
          <Text muted>
            If you think this is a mistake, email {brand.supportEmail} from the address on your account with your 8-digit{' '}
            {brand.name} ID{profile?.user_number ? ` (${profile.user_number})` : ''} and we&apos;ll review it.
          </Text>
        </Card>
        <Button title="Sign out" variant="ghost" onPress={() => void signOut()} />
      </View>
    </SafeAreaView>
  );
}
