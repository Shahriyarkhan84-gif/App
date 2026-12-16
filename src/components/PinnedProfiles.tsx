import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { COVER_NAMES, COVERS, defaultCover, isCoverName } from '@/lib/covers';
import { useFocusedAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';

import { LiveAvatar } from './FollowingLive';
import { PressScale } from './Motion';
import { Avatar, glassShadow, Row, Text, VerifiedTick } from './ui';

export type Pinned = {
  id: string;
  user_number: number | null;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  room: { id: string; mode: string | null } | null;
  /** A test account made by the owner (TEST badge; never live, opens its profile). */
  is_test?: boolean;
  /** Zynalive's own brand account (Official badge). */
  is_official?: boolean;
  /** Old hand-given owner tick: no longer shown or set (5 Nov 2026), kept only because the column exists. */
  owner_verified_at?: string | null;
  /** Passed the ID check (Hosting verified): also earns the blue tick. */
  verified_at?: string | null;
  /** Owner-picked cover name, else the person's own cover photo URL, else a cover from their ID. */
  cover?: string | null;
  coverUrl?: string | null;
};

/** Home's Featured row always has this many cards. */
export const FEATURED_SLOTS = 27;

/**
 * Home's Featured row, filled in this order: real IDs the owner pinned (blue tick only for people who
 * passed the ID check), then real hosts who are live now (added automatically), then Zynalive's Official
 * brand accounts, then "Your spot — go live"
 * invite cards for the empty places. A host going live takes an invite card's place; no made-up
 * people are ever shown. Tapping a person opens their live room when live, otherwise their profile.
 */
export function PinnedProfiles({ refreshKey }: { refreshKey?: unknown }) {
  const { data } = useFeatured(refreshKey);
  const people = (data ?? []).filter((p) => !p.is_test).length;
  return <PinnedRow items={data ?? []} invites={Math.max(0, FEATURED_SLOTS - people)} />;
}

/** Everyone Home features, in order (see PinnedProfiles). refreshKey: pull-to-refresh / live updates. */
export function useFeatured(refreshKey?: unknown) {
  const supabase = useSupabase();
  return useFocusedAsync<Pinned[]>(async () => {
    // `cover` arrives with 20261101030000_pinned_covers.sql; older servers fall back to no cover.
    let pinsRes = await supabase.from('pinned_profiles').select('user_id,position,cover').order('position').order('created_at');
    if (pinsRes.error) pinsRes = await supabase.from('pinned_profiles').select('user_id,position').order('position').order('created_at') as typeof pinsRes;
    if (pinsRes.error) throw pinsRes.error;
    const pins = (pinsRes.data ?? []) as { user_id: string; cover?: string | null }[];
    // Real hosts live right now, most watched first.
    const liveNow = await supabase.from('rooms').select('host_id').eq('status', 'live').order('viewer_count', { ascending: false }).limit(FEATURED_SLOTS);
    const pinned = new Set(pins.map((p) => p.user_id));
    const liveIds = ((liveNow.error ? [] : liveNow.data ?? []) as { host_id: string }[]).map((r) => r.host_id).filter((h) => !pinned.has(h));
    const candidates = [...pins.map((p) => p.user_id), ...liveIds];
    if (!candidates.length) return [];
    const coverOf = new Map(pins.map((p) => [p.user_id, p.cover ?? null]));
    const cols = 'id,user_number,display_name,username,avatar_url,owner_verified_at,verified_at';
    const [profilesRes, rooms, photos] = await Promise.all([
      // `is_official` arrives with 20261101040000_official_accounts.sql; older servers: nobody is official.
      supabase.from('profiles').select(`${cols},is_official,is_test`).in('id', candidates)
        .then((r) => (r.error ? supabase.from('profiles').select(`${cols},is_official`).in('id', candidates) : r))
        .then((r) => (r.error ? supabase.from('profiles').select(cols).in('id', candidates) : r)),
      supabase.from('rooms').select('id,host_id,mode').in('host_id', candidates).eq('status', 'live'),
      // Their own cover photo (gallery position 0), used when the owner picked no cover.
      supabase.from('profile_photos').select('user_id,url').in('user_id', candidates).eq('position', 0),
    ]);
    if (profilesRes.error) throw profilesRes.error;
    if (rooms.error) throw rooms.error;
    const live = new Map(((rooms.data ?? []) as { id: string; host_id: string; mode: string | null }[]).map((r) => [r.host_id, r]));
    const byId = new Map(((profilesRes.data ?? []) as Omit<Pinned, 'room'>[]).map((p) => [p.id, p]));
    const photoOf = new Map(((photos.error ? [] : photos.data ?? []) as { user_id: string; url: string }[]).map((p) => [p.user_id, p.url]));
    const card = (id: string): Pinned[] => {
      const p = byId.get(id);
      if (!p) return []; // deleted accounts lose their pin
      const r = live.get(id);
      return [{ ...p, room: r ? { id: r.id, mode: r.mode } : null, cover: coverOf.get(id) ?? null, coverUrl: photoOf.get(id) ?? null }];
    };
    // Real people first (pinned, then live now), then Zynalive's official accounts: a host going
    // live pushes the last official card out of the row.
    const isOfficial = (id: string) => !!byId.get(id)?.is_official;
    const isTest = (id: string) => !!byId.get(id)?.is_test;
    const pinIds = pins.map((p) => p.user_id);
    const order = [
      ...pinIds.filter((id) => !isOfficial(id) && !isTest(id)),
      ...liveIds,
      ...pinIds.filter(isOfficial),
    ];
    // Test accounts (TEST badge) have their own places after everyone else.
    return [...order.flatMap(card).slice(0, FEATURED_SLOTS), ...pinIds.filter(isTest).flatMap(card)];
  }, [refreshKey], 'pinned');
}

/** Tapping a featured person: their live room when live (never for test IDs), otherwise their profile. */
export function openFeatured(p: Pinned) {
  if (p.room && !p.is_test) {
    if (p.room.mode === 'voice' || p.room.mode === 'video') router.push({ pathname: '/party/[roomId]', params: { roomId: p.room.id } });
    else router.push({ pathname: '/live/[roomId]', params: { roomId: p.room.id } });
  } else {
    router.push({ pathname: '/user/[id]', params: { id: p.id } });
  }
}

/** Blue tick: only for passing the ID check (Hosting verified). */
const ticked = (p: Pinned) => !!p.verified_at;

function coverSource(p: Pinned) {
  return isCoverName(p.cover) ? COVERS[p.cover] : p.coverUrl ? { uri: p.coverUrl } : COVERS[defaultCover(p.id)];
}

/** Home grid picture: the person's own photo filling the card (cover photo, else profile picture), else a cover. */
function gridPhoto(p: Pinned) {
  if (p.coverUrl) return { uri: p.coverUrl };
  if (p.avatar_url) return { uri: p.avatar_url };
  return coverSource(p);
}

/**
 * Home's Discover grid: the featured people as big cover cards. In the live grid's place when nobody
 * is live (live hosts appear here too, with LIVE), and below the live grid otherwise (`hideLive`), so
 * Home is always full.
 */
export function FeaturedGrid({ width, refreshKey, hideLive }: { width: number; refreshKey?: unknown; hideLive?: boolean }) {
  const { c } = useTheme();
  const { data: all } = useFeatured(refreshKey);
  // Below the live grid, people who are live are already shown there.
  const data = hideLive ? all?.filter((p) => !p.room || p.is_test) : all;
  if (!data?.length) return null;
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {data.map((p) => {
          const name = displayName(p);
          return (
            <PressScale key={p.id} scaleTo={0.97} onPress={() => openFeatured(p)} accessibilityRole="button"
              accessibilityLabel={`${name}${p.is_test ? ', test account' : ''}${p.is_official ? ', Zynalive official account' : ''}${p.room ? ', live now' : ''}`}
              style={{ width, height: Math.round(width * 1.1), borderRadius: 12, overflow: 'hidden', backgroundColor: c.surface }}>
              {/* Same look as the live cards: full photo, nothing over it but a small mark and the name. */}
              <Image source={gridPhoto(p)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" transition={150} accessible={false} />
              {p.room && !p.is_test && (
                <View style={{ position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12 }}>
                  {[6, 11, 7].map((h, i) => <View key={i} style={{ width: 3, height: h, borderRadius: 1.5, backgroundColor: '#5EEAD4' }} />)}
                </View>
              )}
              <View style={{ flex: 1, justifyContent: 'flex-end', padding: 10, gap: 6 }}>
                {p.is_test ? <View style={{ alignSelf: 'flex-start' }}><TestBadge /></View>
                  : p.is_official ? <View style={{ alignSelf: 'flex-start' }}><OfficialBadge /></View> : null}
                <Row gap={4}>
                  <Text variant="label" color="#FFFFFF" numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, lineHeight: 22, textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 }}>{name}</Text>
                  {ticked(p) ? <VerifiedTick size={15} /> : null}
                </Row>
              </View>
            </PressScale>
          );
        })}
      </View>
    </View>
  );
}

/** The Featured row itself (also used by previews with sample data). */
export function PinnedRow({ items, invites = 0 }: { items: Pinned[]; invites?: number }) {
  const { c } = useTheme();
  const open = openFeatured;

  return (
    <View style={{ gap: 8 }}>
      <Row gap={6}>
        <Ionicons name="pin" size={14} color={c.primary} />
        <Text variant="label">Featured</Text>
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
        {items.map((p) => {
          const name = displayName(p);
          return (
            <PressScale
              key={p.id}
              scaleTo={0.95}
              onPress={() => open(p)}
              accessibilityRole="button"
              accessibilityLabel={`${name}${p.is_test ? ', test account' : ''}${p.is_official ? ', Zynalive official account' : ''}${ticked(p) ? ', verified' : ''}${p.room ? ', live now' : ''}`}
              style={{ width: 132, height: 176, borderRadius: 18, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}
            >
              <Image
                source={coverSource(p)}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                contentFit="cover"
                transition={150}
                accessible={false}
              />
              <LinearGradient colors={['rgba(7,11,20,0)', 'rgba(7,11,20,0.85)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 96 }} />
              {p.room && (
                <View style={{ position: 'absolute', top: 8, left: 8, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: c.live }}>
                  <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '700' }}>LIVE</Text>
                </View>
              )}
              <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', gap: 4, padding: 10 }}>
                {p.room ? <LiveAvatar uri={p.avatar_url} name={name} size={48} /> : <Avatar uri={p.avatar_url} name={name} size={48} ring={c.primary} />}
                <Row gap={3} style={{ maxWidth: '100%' }}>
                  <Text variant="label" color="#FFFFFF" numberOfLines={1} style={{ flexShrink: 1, fontSize: 13 }}>{name}</Text>
                  {ticked(p) ? <VerifiedTick size={14} /> : null}
                </Row>
                {p.is_test ? <TestBadge /> : p.is_official ? <OfficialBadge /> : p.user_number != null && <Text variant="caption" color="rgba(255,255,255,0.8)">ID {p.user_number}</Text>}
              </View>
            </PressScale>
          );
        })}
        {Array.from({ length: invites }, (_, i) => (
          <PressScale
            key={`invite-${i}`}
            scaleTo={0.95}
            onPress={() => router.push('/create')}
            accessibilityRole="button"
            accessibilityLabel="Free spot. Go live to be featured here"
            style={{ width: 132, height: 176, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: c.glassBorder, borderStyle: 'dashed' }}
          >
            <Image source={COVERS[COVER_NAMES[(items.length + i) % COVER_NAMES.length]]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.55 }} contentFit="cover" accessible={false} />
            <LinearGradient colors={['rgba(7,11,20,0.1)', 'rgba(7,11,20,0.85)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 10 }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)' }}>
                <Ionicons name="videocam" size={22} color="#FFFFFF" />
              </View>
              <Text variant="label" color="#FFFFFF" style={{ fontSize: 13 }}>Your spot</Text>
              <Text variant="caption" color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>Go live to be featured</Text>
            </View>
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}

/** Marks Zynalive's own brand accounts so nobody takes them for a person. */
export function OfficialBadge() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(103,232,249,0.22)', borderWidth: 1, borderColor: 'rgba(103,232,249,0.6)' }}>
      <Ionicons name="shield-checkmark" size={11} color="#67E8F9" />
      <Text variant="caption" color="#E0FBFF" style={{ fontWeight: '700', fontSize: 11 }}>Official</Text>
    </View>
  );
}

/** Marks the owner's test accounts so nobody takes them for a real person. */
export function TestBadge() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(251,191,36,0.22)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.7)' }}>
      <Ionicons name="flask" size={11} color="#FBBF24" />
      <Text variant="caption" color="#FEF3C7" style={{ fontWeight: '700', fontSize: 11 }}>TEST</Text>
    </View>
  );
}
