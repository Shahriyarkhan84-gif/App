import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { PressScale } from './Motion';
import { Avatar, Text } from './ui';
import { fonts, useTheme } from '@/lib/theme';
import { displayName, type Room, roomHref } from '@/lib/types';

/**
 * Home "Bold and lively" (owner's pick S3 from Canva, 9 Dec 2026): a big blue hero banner with the
 * most-watched live host on the right, then a "Top hosts" row of round photos. Both use real live
 * rooms; with nobody live the banner opens Go live instead.
 */
export function HomeHero({ room }: { room: Room | null }) {
  const photo = room ? room.cover_url ?? room.host?.avatar_url ?? null : null;
  const name = room?.host ? displayName(room.host) : null;
  return (
    <PressScale onPress={() => router.push(room ? roomHref(room) : '/create')} scaleTo={0.98} accessibilityRole="button"
      accessibilityLabel={room ? `Live Brighter Together. Watch ${name ?? 'the top live'}` : 'Live Brighter Together. Go live'}
      style={{ height: 168, borderRadius: 20, overflow: 'hidden', shadowColor: '#0C4A6E', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 5 }}>
      <LinearGradient colors={['#0C4A6E', '#0369A1', '#0284C7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
      {photo && (
        <>
          <Image source={{ uri: photo }} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '52%' }} contentFit="cover" accessible={false} />
          {/* Blend the photo into the blue so the words stay readable. */}
          <LinearGradient colors={['#0369A1', 'rgba(3,105,161,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={{ position: 'absolute', right: '30%', top: 0, bottom: 0, width: '22%' }} />
        </>
      )}
      {room && (
        <View style={{ position: 'absolute', top: 10, right: 10, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 7, backgroundColor: '#E11D48' }}>
          <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5 }}>LIVE</Text>
        </View>
      )}
      <View style={{ position: 'absolute', left: 16, top: 14, bottom: 14, width: '58%', justifyContent: 'center' }}>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 30, lineHeight: 32 }}>Live</Text>
        <Text color="#FFC24B" style={{ fontFamily: fonts.brand, fontSize: 30, lineHeight: 32 }}>Brighter</Text>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 30, lineHeight: 32 }}>Together</Text>
        <Text color="rgba(255,255,255,0.88)" style={{ fontSize: 12, marginTop: 6 }} numberOfLines={2}>
          {room && name ? `${name} is live now` : 'Real people. Real fun. Always on.'}
        </Text>
      </View>
    </PressScale>
  );
}

const RINGS = ['#F472B6', '#FFC24B', '#0369A1'];

/** "Top hosts": the most-watched live hosts, round photos with coloured rings; tap to watch. */
export function TopHosts({ rooms }: { rooms: Room[] }) {
  const { c } = useTheme();
  const seen = new Set<string>();
  const hosts = rooms.filter((r) => r.host && !seen.has(r.host_id) && !!seen.add(r.host_id)).slice(0, 12);
  if (hosts.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, backgroundColor: '#BAE6FD' }}>
        <Text accessibilityRole="header" color={c.text} style={{ fontFamily: fonts.brand, fontSize: 17 }}>Top hosts</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
        {hosts.map((r, i) => (
          <PressScale key={r.id} onPress={() => router.push(roomHref(r))} scaleTo={0.92} accessibilityRole="button"
            accessibilityLabel={`${displayName(r.host!)}, live`}>
            <Avatar uri={r.host?.avatar_url} name={displayName(r.host!)} size={62} ring={RINGS[i % RINGS.length]} />
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}
