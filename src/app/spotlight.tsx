import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FadeIn, PressScale } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Text } from '@/components/ui';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts } from '@/lib/theme';
import { displayName, normalizeRooms, ROOM_SELECT, roomHref, type Room } from '@/lib/types';

/**
 * The "second floor" page (owner, 9 Dec 2026, Bigo style), opened by pulling Home down and releasing:
 * the full "Live Brighter Together" banner with the most-watched live host and the next top lives.
 */
export default function SpotlightScreen() {
  const supabase = useSupabase();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('rooms').select(ROOM_SELECT).eq('status', 'live').order('viewer_count', { ascending: false }).limit(7);
    if (error) throw error;
    return normalizeRooms(data);
  }, [], 'spotlight');
  const top: Room | null = data?.[0] ?? null;
  const rest = (data ?? []).slice(1);
  const photo = top ? top.cover_url ?? top.host?.avatar_url ?? null : null;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={{ flex: 1, backgroundColor: '#0C4A6E' }}>
      <Stack.Screen options={{ headerShown: false, animation: 'slide_from_bottom' }} />
      <StatusBar style="light" />
      <LinearGradient colors={['#0C4A6E', '#0369A1', '#0284C7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
          <View style={{ height: 520 }}>
            {photo && <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />}
            <LinearGradient colors={['rgba(12,74,110,0.55)', 'rgba(12,74,110,0.05)', 'rgba(3,105,161,0.95)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
            <FadeIn style={{ position: 'absolute', left: 20, right: 20, bottom: 28, gap: 10 }} from={30}>
              <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 46, lineHeight: 48 }}>Live</Text>
              <Text color="#FFC24B" style={{ fontFamily: fonts.brand, fontSize: 46, lineHeight: 48, marginTop: -10 }}>Brighter</Text>
              <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 46, lineHeight: 48, marginTop: -10 }}>Together</Text>
              {top ? (
                <PressScale onPress={() => router.replace(roomHref(top))} accessibilityRole="button" accessibilityLabel={`Watch ${displayName(top.host)}`}
                  style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, height: 48, borderRadius: 24, backgroundColor: '#FFC24B', marginTop: 6 }}>
                  <Ionicons name="play" size={18} color="#2A1A00" />
                  <Text color="#2A1A00" style={{ fontFamily: fonts.bold, fontSize: 16 }}>{`Watch ${displayName(top.host)}`}</Text>
                </PressScale>
              ) : (
                <PressScale onPress={() => router.replace('/create')} accessibilityRole="button" accessibilityLabel="Go live"
                  style={{ alignSelf: 'flex-start', paddingHorizontal: 18, height: 48, borderRadius: 24, backgroundColor: '#FFC24B', justifyContent: 'center', marginTop: 6 }}>
                  <Text color="#2A1A00" style={{ fontFamily: fonts.bold, fontSize: 16 }}>Be the first to go live</Text>
                </PressScale>
              )}
            </FadeIn>
            <PressScale onPress={close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}
              style={{ position: 'absolute', top: insets.top + 8, right: 14, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="chevron-up" size={24} color="#FFFFFF" />
            </PressScale>
          </View>
          {rest.length > 0 && (
            <View style={{ padding: 16, gap: 12 }}>
              <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 20 }}>More live now</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {rest.map((r, i) => (
                  <FadeIn key={r.id} delay={80 * i} style={{ width: '48%', flexGrow: 1 }}>
                    <PressScale onPress={() => router.replace(roomHref(r))} accessibilityRole="button" accessibilityLabel={`Watch ${displayName(r.host)}`}
                      style={{ height: 180, borderRadius: 16, overflow: 'hidden', backgroundColor: '#075985' }}>
                      {(r.cover_url ?? r.host?.avatar_url) && <Image source={{ uri: r.cover_url ?? r.host?.avatar_url ?? '' }} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />}
                      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']} style={StyleSheet.absoluteFill} />
                      <Text color="#FFFFFF" numberOfLines={1} style={{ position: 'absolute', left: 10, right: 10, bottom: 10, fontFamily: fonts.bold, fontSize: 15 }}>{displayName(r.host)}</Text>
                    </PressScale>
                  </FadeIn>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      </StateView>
    </View>
  );
}
