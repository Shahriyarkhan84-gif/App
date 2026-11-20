import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import { View } from 'react-native';

import { useTheme } from '@/lib/theme';
import { displayName, type Room, roomHref } from '@/lib/types';

import { PressScale } from './Motion';
import { compactNumber, RoleBadges, Text } from './ui';

/**
 * Live-app grid card: full-bleed cover, a small sound-bars mark top-left (with "PK" or "Party" when it
 * applies), the viewer count top-right, a TOP rank pill above the name, and the host's name at the
 * bottom. No pills or fades over the photo; soft text shadows keep the text readable.
 */
export function RoomCard({ room, width, reason, rank }: { room: Room; width: number; reason?: string | null; rank?: number }) {
  const { radius } = useTheme();
  const cover = room.cover_url ?? room.host?.avatar_url;
  const name = displayName(room.host);
  const country = room.host?.country;
  const tag = room.current_battle_id ? 'PK' : room.mode === 'voice' || room.mode === 'video' ? 'Party' : null;
  return (
    <Link href={roomHref(room)} asChild>
      <PressScale style={{ width }} scaleTo={0.97} accessibilityLabel={`Watch ${name} live${tag ? ` (${tag})` : ''}${room.title ? `: ${room.title}` : ''}${country ? `, ${country}` : ''}. ${room.viewer_count} watching${rank ? `. Top ${rank}` : ''}`}>
        {/* Solid dark card (Clean Daylight keeps video tiles dark so the white text always reads). */}
        <View style={{ width, height: Math.round(width * 1.1), borderRadius: radius[12], overflow: 'hidden', backgroundColor: '#0F172A' }}>
          {cover ? <Image source={cover} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : (
            <LinearGradient colors={[NO_COVER[(name.charCodeAt(0) || 0) % NO_COVER.length], '#020617']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="display" color="rgba(255,255,255,0.16)" style={{ fontSize: 88, lineHeight: 100 }}>{name.replace('@', '').slice(0, 1).toUpperCase()}</Text>
            </LinearGradient>
          )}
          <View style={{ position: 'absolute', top: 8, left: 10, right: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Bars color={BARS} />
              {tag && <Text variant="label" color="#fff" style={[SHADOW, { fontSize: 15, lineHeight: 18 }]}>{tag}</Text>}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Ionicons name="person-outline" size={14} color="#fff" style={SHADOW} />
              <Text variant="label" color="#fff" style={[SHADOW, { fontSize: 15, lineHeight: 18, fontVariant: ['tabular-nums'] }]}>{compactNumber(room.viewer_count)}</Text>
            </View>
          </View>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 10, paddingTop: 36, paddingBottom: 10, gap: 6 }}>
            {rank !== undefined && (
              <LinearGradient colors={RANK_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, height: 22, paddingHorizontal: 8, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)' }}>
                <Ionicons name="trophy" size={11} color="#FFE082" />
                <Text variant="caption" color="#fff" style={{ fontSize: 12, lineHeight: 14, fontWeight: '700' }}>Top {rank}</Text>
              </LinearGradient>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text variant="label" color="#fff" style={[SHADOW, { fontSize: 17, lineHeight: 22, flexShrink: 1 }]} numberOfLines={1}>{name}</Text>
              <RoleBadges profile={room.host} small />
            </View>
          </View>
        </View>
        {reason && <Text variant="caption" faint numberOfLines={1} style={{ marginTop: 4 }}>{reason}</Text>}
      </PressScale>
    </Link>
  );
}

const BARS = '#5EEAD4';
const RANK_GRADIENT = ['#3B82F6', '#2563EB'] as const;
const SHADOW = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 } as const;

/** Static "sound bars" live mark used on cards (three bars, no animation). */
// Cards without a cover photo: a deep blue, teal or slate top fading to near-black.
const NO_COVER = ['#1E3A8A', '#0F766E', '#334155', '#1D4ED8'];

function Bars({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12 }}>
      {[6, 11, 7].map((h, i) => <View key={i} style={{ width: 3, height: h, borderRadius: 1.5, backgroundColor: color }} />)}
    </View>
  );
}
