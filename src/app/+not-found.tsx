import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack, usePathname } from 'expo-router';
import { View } from 'react-native';

import { FadeIn } from '@/components/Motion';
import { Button, Screen, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { useTheme } from '@/lib/theme';

/** Custom 404: any address that isn't a page (a broken link, an old link, a typo). */
export default function NotFoundScreen() {
  const { c } = useTheme();
  const path = usePathname();
  return (
    <Screen edges={['top', 'bottom']}>
      <Stack.Screen options={{ title: 'Page not found', headerShown: false }} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <FadeIn style={{ alignItems: 'center', gap: 14 }}>
          <LinearGradient colors={['#6B52FF', '#338CFF', '#1AD1EB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="compass-outline" size={40} color="#FFFFFF" />
          </LinearGradient>
          <Text variant="display" style={{ fontSize: 44, lineHeight: 50 }}>404</Text>
          <Text variant="h2" style={{ textAlign: 'center' }}>This page doesn&apos;t exist</Text>
          <Text muted style={{ textAlign: 'center' }}>
            The link may be broken or the page may have moved. Head back to {brand.name} and keep watching.
          </Text>
          {!!path && path !== '/' && <Text variant="caption" faint selectable style={{ textAlign: 'center' }}>{path}</Text>}
        </FadeIn>
        <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 8 }}>
          <Button title={`Go to ${brand.name}`} onPress={() => router.replace('/')} icon={<Ionicons name="home-outline" size={18} color={c.primaryText} />} />
          {router.canGoBack() && (
            <Button title="Go back" variant="secondary" onPress={() => router.back()} icon={<Ionicons name="arrow-back" size={18} color={c.text} />} />
          )}
        </View>
      </View>
    </Screen>
  );
}
