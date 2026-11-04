import { Link } from 'expo-router';
import { Platform, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { setConsent, useAnalyticsConsent } from '@/lib/consent';
import { useTheme } from '@/lib/theme';

/** Website only: asks before analytics runs. Sign-in cookies are essential and always on. */
export function CookieBanner() {
  const { c } = useTheme();
  const consent = useAnalyticsConsent();
  if (Platform.OS !== 'web' || consent !== null) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{
        position: 'absolute', left: 12, right: 12, bottom: 12, maxWidth: 560, alignSelf: 'center', zIndex: 1000,
        padding: 16, gap: 12, borderRadius: 20, backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.glassEdge,
        shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 20, shadowOffset: { width: 0, height: 8 },
      }}
    >
      <Text variant="label">Cookies on {brand.name}</Text>
      <Text variant="bodySmall" muted>
        We use essential cookies to keep you signed in. With your OK, we also use analytics to see which features people use and fix problems.{' '}
        <Link href="/privacy" style={{ color: c.primary }}>Privacy policy</Link>
      </Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Reject" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void setConsent('denied')} />
        <Button title="Accept" size="sm" style={{ flex: 1 }} onPress={() => void setConsent('granted')} />
      </View>
    </View>
  );
}
