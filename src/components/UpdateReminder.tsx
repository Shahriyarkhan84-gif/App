import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import { type AppRelease, currentBuild, updateAvailable, updateUrl } from '@/lib/appUpdate';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

/**
 * Owner, 13 Nov 2026: people on an old version can keep using it, and get a reminder each time the
 * app opens. A slim bar at the top with Update (opens the download) and a close button (hides it until next launch).
 */
export function UpdateReminder() {
  const supabase = useSupabase();
  const { isSignedIn } = useAuth();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [hidden, setHidden] = useState(false);
  const build = currentBuild();
  const { data } = useAsync(async () => {
    if (!isSignedIn || build === null || Platform.OS === 'web') return null;
    const { data } = await supabase.from('platform_settings').select('value').eq('key', 'app_release').maybeSingle();
    return (data?.value ?? null) as AppRelease | null;
  }, [isSignedIn, build]);
  if (hidden || !updateAvailable(data, build)) return null;
  const url = updateUrl(data);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 6, left: 12, right: 12, zIndex: 50 }}>
      <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 6, paddingVertical: 8, borderRadius: 12, backgroundColor: c.primary, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}>
        <Ionicons name="arrow-up-circle" size={22} color="#FFFFFF" />
        <Text color="#FFFFFF" style={{ flex: 1, fontWeight: '600' }} numberOfLines={2}>
          A new version of Zynalive is ready{data?.version ? ` (${data.version})` : ''}
        </Text>
        {url && (
          <Pressable onPress={() => void Linking.openURL(url)} accessibilityRole="button" accessibilityLabel="Update the app" hitSlop={6}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#FFFFFF' }}>
            <Text color={c.primary} style={{ fontWeight: '800' }}>Update</Text>
          </Pressable>
        )}
        <Pressable onPress={() => setHidden(true)} accessibilityRole="button" accessibilityLabel="Remind me later" hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="close" size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}
