import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { liveColors as c } from '@/lib/theme';

import { Avatar, Text } from './ui';

export type PartyMode = 'voice' | 'video';
/** Voice party seat layout the host picks: rows under a big host seat, or a circle round a table. */
export type PartyLayout = 'spotlight' | 'round';

/** One seat on the party stage: seat 0 is the host, 1…N are guests, `user` null is an empty seat. */
export type Seat = {
  seat: number;
  user: { id: string; name: string; avatar_url?: string | null } | null;
  muted?: boolean;
};

type Props = {
  mode: PartyMode;
  layout?: PartyLayout;
  seats: Seat[];
  speaking: Set<string>;
  /** Video tile for a user, or null when their camera isn't on (video parties only). */
  renderVideo?: (userId: string) => ReactNode | null;
  onSeatPress?: (seat: Seat) => void;
};

// Figma "Audio live + Multi-live · 3 options each" (13 Nov): video parties use B (3 × 3 grid, host 2 × 2),
// voice parties A (Spotlight) — or Round table when the host switches to it.
const TILE_BG: [string, string][] = [['#1E3A5F', '#0B1220'], ['#3B0764', '#0B1220'], ['#064E3B', '#0B1220'], ['#7C2D12', '#0B1220'], ['#312E81', '#0B1220'], ['#134E4A', '#0B1220']];
const HOST_BG: [string, string] = ['#1E3A8A', '#0E7490'];
const PILL = 'rgba(5,11,20,0.55)';

export function PartySeats({ mode, layout = 'spotlight', seats, speaking, renderVideo, onSeatPress }: Props) {
  const talking = (s: Seat) => !!s.user && speaking.has(s.user.id);
  // Zoomed out (owner, 22 Nov 2026): the camera grid uses 80% of the width, centred, so the room feels less crowded.
  if (mode === 'video') return <View style={{ width: '80%', maxWidth: 420, alignSelf: 'center' }}><VideoStage seats={seats} talking={talking} renderVideo={renderVideo} onSeatPress={onSeatPress} /></View>;
  return layout === 'round'
    ? <RoundTable seats={seats} talking={talking} onSeatPress={onSeatPress} />
    : <Spotlight seats={seats} talking={talking} onSeatPress={onSeatPress} />;
}

type StageProps = { seats: Seat[]; talking: (s: Seat) => boolean; onSeatPress?: (s: Seat) => void };

/**
 * Video party (owner's pick B, Figma "Audio live + Multi-live · 3 options", 13 Nov): a 3-wide grid where
 * the host takes the big 2 × 2 corner; guests fill the right column and the row below, then further rows.
 */
function VideoStage({ seats, talking, renderVideo, onSeatPress }: StageProps & { renderVideo?: Props['renderVideo'] }) {
  const [width, setWidth] = useState(0);
  const [host, ...guests] = seats;
  const gap = 4;
  const cell = (width - gap * 2) / 3;
  const slot = (i: number): [number, number] => (i === 0 ? [2, 0] : i === 1 ? [2, 1] : [(i - 2) % 3, 2 + Math.floor((i - 2) / 3)]);
  const rows = guests.length <= 2 ? 2 : 2 + Math.ceil((guests.length - 2) / 3);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ width: '100%', height: width > 0 ? rows * cell + (rows - 1) * gap : undefined }}>
      {width > 0 && host && (
        <View style={{ position: 'absolute', left: 0, top: 0 }}>
          <VideoTile seat={host} host talking={talking(host)} width={cell * 2 + gap} height={cell * 2 + gap} video={host.user && renderVideo ? renderVideo(host.user.id) : null} onPress={onSeatPress} />
        </View>
      )}
      {width > 0 && guests.map((s, i) => {
        const [cx, cy] = slot(i);
        return (
          <View key={s.seat} style={{ position: 'absolute', left: cx * (cell + gap), top: cy * (cell + gap) }}>
            <VideoTile seat={s} index={i} talking={talking(s)} width={cell} height={cell} video={s.user && renderVideo ? renderVideo(s.user.id) : null} onPress={onSeatPress} />
          </View>
        );
      })}
    </View>
  );
}

function VideoTile({ seat, host, index = 0, talking, width, height, video, onPress }: {
  seat: Seat; host?: boolean; index?: number; talking: boolean; width: number; height: number; video: ReactNode | null; onPress?: (s: Seat) => void;
}) {
  const u = seat.user;
  return (
    <Pressable
      onPress={() => onPress?.(seat)}
      accessibilityRole="button"
      accessibilityLabel={u ? `${u.name}${host ? ', host' : ''}${talking ? ', speaking' : ''}` : `Empty seat ${seat.seat}, tap to join`}
      style={{
        width, height, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
        borderWidth: talking || host ? 2 : 1, borderColor: talking ? c.primary : host ? 'rgba(103,232,249,0.45)' : c.glassBorder,
        backgroundColor: u ? undefined : c.glassFill,
      }}
    >
      {u && <LinearGradient colors={host ? HOST_BG : TILE_BG[index % TILE_BG.length]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
      {video}
      {u && !video && <Avatar uri={u.avatar_url} name={u.name} size={host ? 72 : Math.min(52, Math.round(width * 0.45))} ring="rgba(255,255,255,0.5)" />}
      {u && <LinearGradient colors={['rgba(5,11,20,0)', 'rgba(5,11,20,0.6)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' }} pointerEvents="none" />}
      {!u && (
        <View style={{ alignItems: 'center', gap: 8 }}>
          <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="add" size={22} color="#fff" />
          </LinearGradient>
          <Text variant="caption" color="#CBD5E1" style={{ fontSize: 11 }}>Tap to join</Text>
        </View>
      )}
      <View style={{ position: 'absolute', top: 8, left: 8 }}>
        {host ? <HostBadge /> : (
          <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: PILL, alignItems: 'center', justifyContent: 'center' }}>
            <Text variant="caption" color="#fff" style={{ fontSize: 10, fontWeight: '700' }}>{seat.seat}</Text>
          </View>
        )}
      </View>
      {u && (
        <View style={{ position: 'absolute', left: 8, bottom: 8, maxWidth: width - 16, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: PILL }}>
          {seat.muted && <Ionicons name="mic-off" size={12} color={c.danger} />}
          <Text variant="caption" color="#fff" numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', flexShrink: 1 }}>{u.name}</Text>
        </View>
      )}
      {host && u && (
        <View style={{ position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: '#E11D48' }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: '#fff' }} />
          <Text variant="caption" color="#fff" style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.5 }}>LIVE</Text>
        </View>
      )}
    </Pressable>
  );
}

function HostBadge({ label = 'Host' }: { label?: string }) {
  return (
    <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 }}>
      <Text variant="caption" color="#06121F" numberOfLines={1} style={{ fontSize: 10, fontWeight: '700' }}>{label}</Text>
    </LinearGradient>
  );
}

/** Voice party, Spotlight (owner's pick A, 13 Nov): the host big on top with a gold ring, guests in rows of four. */
function Spotlight({ seats, talking, onSeatPress }: StageProps) {
  const [host, ...guests] = seats;
  return (
    <View style={{ gap: 18, alignItems: 'center' }}>
      {host && <VoiceSeat seat={host} host size={84} talking={talking(host)} onPress={onSeatPress} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, width: '100%' }}>
        {guests.map((s) => (
          <View key={s.seat} style={{ width: '25%', alignItems: 'center' }}>
            <VoiceSeat seat={s} size={58} talking={talking(s)} onPress={onSeatPress} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Voice party, Round table: the host at a glass table, guests in a circle around it. */
function RoundTable({ seats, talking, onSeatPress }: StageProps) {
  const [width, setWidth] = useState(0);
  const [host, ...guests] = seats;
  const box = Math.min(width, 360);
  const mid = box / 2;
  const radius = box * 0.37;
  const seatW = 76;
  const table = box * 0.54;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ width: '100%', alignItems: 'center' }}>
      {box > 0 && (
        <View style={{ width: box, height: box }}>
          <View style={{ position: 'absolute', left: mid - table / 2, top: mid - table / 2, width: table, height: table, borderRadius: table / 2, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassBorder }} />
          {host && (
            <View style={{ position: 'absolute', left: mid - 50, top: mid - 52, width: 100, alignItems: 'center' }}>
              <VoiceSeat seat={host} host size={76} talking={talking(host)} onPress={onSeatPress} badgeOnly />
            </View>
          )}
          {guests.map((s, i) => {
            const angle = ((-90 + (i * 360) / guests.length) * Math.PI) / 180;
            return (
              <View key={s.seat} style={{ position: 'absolute', width: seatW, alignItems: 'center', left: mid + radius * Math.cos(angle) - seatW / 2, top: mid + radius * Math.sin(angle) - 38 }}>
                <VoiceSeat seat={s} size={54} talking={talking(s)} onPress={onSeatPress} />
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function VoiceSeat({ seat, host, size, talking, onPress, badgeOnly }: {
  seat: Seat; host?: boolean; size: number; talking: boolean; onPress?: (s: Seat) => void; badgeOnly?: boolean;
}) {
  const u = seat.user;
  const ring = size + 8;
  return (
    <Pressable
      onPress={() => onPress?.(seat)}
      accessibilityRole="button"
      accessibilityLabel={u ? `${u.name}${host ? ', host' : ''}${talking ? ', speaking' : ''}${seat.muted ? ', muted' : ''}` : `Empty seat ${seat.seat}`}
      style={{ alignItems: 'center', gap: 6, width: Math.max(size + 18, 72) }}
    >
      <View style={{ width: ring, height: ring, alignItems: 'center', justifyContent: 'center' }}>
        {/* While someone talks: a blue ring (no decorative circles, owner 8 Nov). */}
        {u && host && !talking && <View style={{ position: 'absolute', width: ring, height: ring, borderRadius: ring / 2, backgroundColor: '#F2B33D' }} />}
        {u && talking && (
          <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ position: 'absolute', width: ring, height: ring, borderRadius: ring / 2, shadowColor: c.primary, shadowOpacity: talking ? 0.8 : 0.3, shadowRadius: talking ? 14 : 8, shadowOffset: { width: 0, height: 0 } }} />
        )}
        {u ? (
          <Avatar uri={u.avatar_url} name={u.name} size={size} ring={host || talking ? c.background : undefined} />
        ) : (
          <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="add" size={20} color={c.textMuted} />
          </View>
        )}
        {u && seat.muted && (
          <View style={{ position: 'absolute', right: 0, bottom: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: '#0B1220', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="mic-off" size={12} color={c.danger} />
          </View>
        )}
        {host && (
          <View style={{ position: 'absolute', bottom: -8 }}>
            <HostBadge label={badgeOnly && u ? `${u.name} · Host` : 'Host'} />
          </View>
        )}
      </View>
      {!badgeOnly && (
        <Text variant="caption" color={u ? (host ? '#fff' : c.text) : c.textMuted} numberOfLines={1}
          style={{ fontSize: host ? 15 : 12, fontWeight: host ? '700' : '500', marginTop: host ? 6 : 0, maxWidth: Math.max(size + 18, 72) }}>
          {u ? u.name : host ? 'Host' : String(seat.seat)}
        </Text>
      )}
    </Pressable>
  );
}
