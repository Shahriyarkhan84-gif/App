import { useAuth } from '@clerk/clerk-expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';

import { LiveEventBanner } from '@/components/EventRow';
import { FeaturedGrid, PinnedProfiles } from '@/components/PinnedProfiles';
import { RoomCard } from '@/components/RoomCard';
import { LiveBell } from '@/components/FollowingLive';
import { useTabBarSpace } from '@/components/Menus';
import { FadeIn, PressScale, stagger } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, glassShadow, IconButton, Row, Screen, Text } from '@/components/ui';
import { hasFeature } from '@/lib/brand';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useContentWidth } from '@/lib/layout';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { CATEGORIES, categoryLabel, displayName, normalizeRooms, ROOM_SELECT, type Room, roomHref } from '@/lib/types';

/** Live rooms fetched for Home; Popular, Following, Nearby and New are all cut from this list. */
const LIVE_LIMIT = 200;

type Feed = 'following' | 'popular' | 'nearby' | 'new';
const FEEDS: { id: Feed; label: string }[] = [
  { id: 'following', label: 'Following' },
  { id: 'popular', label: 'Popular' },
  { id: 'nearby', label: 'Nearby' },
  { id: 'new', label: 'New' },
];
const CHIPS = ['all', ...CATEGORIES] as const;
/** Cards drawn at first; more are added as you scroll, so cheap phones never lay out every live at once. */
const PAGE = 24;
/** Bigo-style dense grid: thin outer padding and gaps. */
const GRID_PAD = 8;
const GRID_GAP = 6;

// live: top 60 by viewers (Popular). Following and New load their own lists, so smaller and newer
// rooms still show once more than 60 rooms are live.
type HomeData = { all: Room[]; live: Room[]; followingLive: Room[]; newest: Room[]; followed: Set<string>; recommended: Map<string, { reason: string | null; score: number }>; hiddenNearby: Set<string> };

export default function HomeScreen() {
  const tabSpace = useTabBarSpace();
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { profile } = useProfile();
  const { c } = useTheme();
  const offline = useOffline();
  const width = useContentWidth();
  const [feed, setFeed] = useState<Feed>('popular');
  const [category, setCategory] = useState<(typeof CHIPS)[number]>('all');
  // 2 columns on every phone width (compact through xlarge); 4 on tablets, 5 on wide computer screens.
  const columns = width > 1200 ? 5 : width > 700 ? 4 : 2;
  const cardWidth = (Math.min(width, 1100) - GRID_PAD * 2 - GRID_GAP * (columns - 1)) / columns;

  const { data, error, loading, reload } = useFocusedAsync<HomeData>(async () => {
    // One round trip: the server is far away (us-east-1), so every sequential request adds ~0.5 s.
    // Popular, Following and New are all cut from the same list of live rooms.
    const [live, follows, recs, hidden] = await Promise.all([
      supabase.from('rooms').select(ROOM_SELECT).eq('status', 'live').order('viewer_count', { ascending: false }).limit(LIVE_LIMIT),
      supabase.from('follows').select('followee_id').eq('follower_id', userId!),
      // Written by the Recommendations agent (LangGraph worker).
      supabase.from('user_recommendations').select('room_id,reason,score').eq('user_id', userId!).order('score', { ascending: false }).limit(10),
      // Hosts in your country who hid their lives from Nearby (Settings → Privacy). Ignored if it fails.
      profile?.country
        ? supabase.from('profiles').select('id').eq('country', profile.country).eq('hide_from_nearby', true).limit(1000)
        : Promise.resolve({ data: [] as { id: string }[], error: null }),
    ]);
    if (live.error) throw live.error;
    if (follows.error) throw follows.error;
    const all = normalizeRooms(live.data);
    const followedIds = new Set((follows.data ?? []).map((f) => f.followee_id));
    return {
      all,
      live: all.slice(0, 60),
      followingLive: all.filter((r) => followedIds.has(r.host_id)).slice(0, 60),
      newest: [...all].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, 60),
      followed: followedIds,
      recommended: new Map((recs.data ?? []).map((r) => [r.room_id, { reason: r.reason, score: r.score }])),
      hiddenNearby: new Set(hidden.error ? [] : (hidden.data ?? []).map((p) => p.id)),
    };
  }, [userId, profile?.country], `home:${userId}`);

  // Rooms going live/offline update the feed in real time, without hearing every viewer-count change
  // (those update `rooms` many times a second while it stays 'live'): a new live inserts a `streams`
  // row, and a room leaving 'live' is the only update that matches status=neq.live.
  const liveIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    liveIds.current = new Set((data?.all ?? []).map((r) => r.id));
  }, [data]);
  // Debounced, and never before the first load.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current); }, []);
  const refetchSoon = () => {
    if (!data || pending.current) return;
    pending.current = setTimeout(() => { pending.current = null; reload(); }, 1500);
  };
  useRealtime('rooms', 'status=neq.live', (p) => {
    const id = (p.new as { id?: string }).id;
    if (id && liveIds.current.has(id)) refetchSoon();
  }, true, 'UPDATE');
  useRealtime('streams', undefined, (p) => {
    const roomId = (p.new as { room_id?: string }).room_id;
    if (roomId && !liveIds.current.has(roomId) && liveIds.current.size < LIVE_LIMIT) refetchSoon();
  }, true, 'INSERT');

  const allRooms = data ? pickFeed(data, feed, profile?.country ?? null, profile?.interests).filter((r) => category === 'all' || r.category === category) : [];
  // How many cards are drawn; starts again at one page when the feed or category changes.
  const listKey = `${feed}:${category}`;
  const [shown, setShown] = useState({ key: listKey, n: PAGE });
  const shownCount = shown.key === listKey ? shown.n : PAGE;
  const rooms = allRooms.slice(0, shownCount);
  const viewHeight = useRef(0);
  const nearEnd = (seen: number, contentHeight: number) => {
    if (shownCount < allRooms.length && seen > contentHeight - 600) setShown({ key: listKey, n: shownCount + PAGE });
  };
  const showMore = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    nearEnd(layoutMeasurement.height + contentOffset.y, contentSize.height);
  };
  // TOP 1–4 follow real viewer order (data.live is sorted by viewers), not AI picks.
  const topRank = (id: string) => {
    const i = data ? data.live.findIndex((r) => r.id === id) : -1;
    return i >= 0 && i <= 3 ? i + 1 : undefined;
  };
  // Highest-viewed live room currently in a PK battle, if any — the Home screen's entry point into that fight.
  const battleRoom = data?.live.find((r) => r.current_battle_id) ?? null;
  const emptyCopy = {
    following: { title: 'No one you follow is live', body: 'Follow hosts you like and they will show up here.' },
    popular: { title: 'No one is live right now', body: 'Be the first — tap Go live.' },
    nearby: { title: 'No one nearby is live', body: profile?.country ? 'Try Popular to see everyone.' : 'Add your country in Edit profile to see hosts near you.' },
    new: { title: 'No new lives yet', body: 'Check back soon, or go live yourself.' },
  }[feed];

  // Empty feeds stay inside the page (below the banners) rather than replacing it.
  const emptyState: { title: string; body?: string } = category === 'all' ? emptyCopy : { title: `No ${categoryLabel(category)} lives`, body: 'Try another category.' };
  const state = resolveState({ offline, loading, error, data, onRetry: reload });

  const showBanners = feed === 'popular' && category === 'all';
  const grid = (list: Room[], offset: number) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP }}>
      {list.map((r, j) => (
        <FadeIn key={`${feed}-${category}-${r.id}`} delay={stagger(offset + j, 30, 150)} duration={250} from={12}>
          <RoomCard
            room={r}
            width={cardWidth}
            reason={feed === 'popular' ? data?.recommended.get(r.id)?.reason : null}
            rank={feed === 'popular' && category === 'all' ? topRank(r.id) : undefined}
          />
        </FadeIn>
      ))}
    </View>
  );


  return (
    <Screen>
      <View style={{ paddingHorizontal: GRID_PAD + 4, paddingTop: 4, maxWidth: 1100, width: '100%', alignSelf: 'center' }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <FeedTabs value={feed} onChange={setFeed} />
          <Row gap={0}>
            {hasFeature('partyRooms') && <IconButton icon="search" label="Search" bg="transparent" onPress={() => router.push('/party')} />}
            <LiveBell rooms={data ? data.followingLive : []} />
          </Row>
        </Row>
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: GRID_PAD + 4, paddingTop: 6, paddingBottom: 8 }}>
          {CHIPS.map((k) => <SmallChip key={k} label={k === 'all' ? 'All' : categoryLabel(k)} selected={category === k} onPress={() => setCategory(k)} />)}
        </ScrollView>
      </View>
      <StateView state={state}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: GRID_PAD, paddingBottom: tabSpace + 32, gap: GRID_GAP, maxWidth: 1100, width: '100%', alignSelf: 'center' }}
          refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={reload} tintColor={c.text} />}
          onScroll={showMore}
          scrollEventThrottle={200}
          onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; }}
          // A tall screen (tablet, web) may show a whole page without scrolling: fill it.
          onContentSizeChange={(_w, h) => nearEnd(viewHeight.current, h)}
        >
          {rooms.length === 0 ? (
            <>
              {/* Nobody live here: a slim "go live" card, then featured people fill the page. */}
              <PressScale onPress={() => router.push('/create')} accessibilityRole="button" accessibilityLabel={`${emptyState.title}. Go live`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.live }}>
                  <Ionicons name="videocam" size={20} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="label">{emptyState.title}</Text>
                  {emptyState.body && <Text variant="bodySmall" muted>{emptyState.body}</Text>}
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
              </PressScale>
              {category === 'all' && <FeaturedGrid width={cardWidth} refreshKey={data} />}
            </>
          ) : (
            <>
              {/* Featured IDs (pinned, live, official, test) above the live grid. */}
              {showBanners && <PinnedProfiles refreshKey={data} />}
              {/* Aurora dark: a row of who's live, each in a glowing ring, above the grid. */}
              {rooms.length > 2 && <LiveStories rooms={allRooms.slice(0, 12)} />}
              {/* The chips lead into the grid; the event and PK banners sit after the first two rows. */}
              {grid(rooms.slice(0, columns * 2), 0)}
              {showBanners && (
                <>
                  {hasFeature('events') && <FadeIn><LiveEventBanner /></FadeIn>}
                  {hasFeature('pkBattles') && <FadeIn><PkBattleBanner room={battleRoom} /></FadeIn>}
                </>
              )}
              {rooms.length > columns * 2 && grid(rooms.slice(columns * 2), columns * 2)}
              {/* The featured IDs keep Home full below the lives. */}
              {showBanners && <FeaturedGrid width={cardWidth} refreshKey={data} hideLive />}
            </>
          )}
          {rooms.length === 0 && showBanners && (
            <>
              {hasFeature('events') && <FadeIn><LiveEventBanner /></FadeIn>}
              {hasFeature('pkBattles') && <FadeIn><PkBattleBanner room={battleRoom} /></FadeIn>}
            </>
          )}
        </ScrollView>
      </StateView>
    </Screen>
  );
}

/** Hosts who are live now, as a sideways row of photos in cyan-to-violet rings; tap to watch. */
function LiveStories({ rooms }: { rooms: Room[] }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: 4, paddingBottom: 6 }}>
      {rooms.map((r) => {
        const name = displayName(r.host);
        return (
          <PressScale key={r.id} onPress={() => router.push(roomHref(r))} accessibilityRole="button" accessibilityLabel={`Watch ${name}, live`} scaleTo={0.94} style={{ alignItems: 'center', gap: 4, width: 64 }}>
            <View style={{ borderRadius: 32, shadowColor: c.primary, shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } }}>
              <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 2.5, borderRadius: 32 }}>
                <Avatar uri={r.host?.avatar_url} name={name} size={56} ring={c.background} />
              </LinearGradient>
            </View>
            <Text variant="caption" color={c.textMuted} numberOfLines={1}>{name}</Text>
          </PressScale>
        );
      })}
    </ScrollView>
  );
}

/** Always shown on Popular: opens the live battle when there is one, otherwise the rankings. */
function PkBattleBanner({ room }: { room: Room | null }) {
  const { c, radius } = useTheme();
  return (
    <PressScale
      onPress={() => (room ? router.push(roomHref(room)) : hasFeature('rankings') ? router.push('/rankings') : undefined)}
      accessibilityRole="button"
      accessibilityLabel={room ? 'Watch the live PK battle' : 'PK Battle Night. See the top hosts'}
      scaleTo={0.98}
    >
      <Row style={{ padding: 14, borderRadius: radius[12], backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
        <View style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: c.goldSurface, borderWidth: 1, borderColor: c.goldBorder, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.gold }}>PK</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h3">PK Battle Night</Text>
          <Text variant="bodySmall" muted>{room ? 'Live now — gifts decide the winner' : 'Hosts go head-to-head — gifts decide the winner'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={c.textFaint} />
      </Row>
    </PressScale>
  );
}

function pickFeed(data: HomeData, feed: Feed, country: string | null, interests: string[] = []): Room[] {
  switch (feed) {
    case 'following':
      return data.followingLive;
    case 'nearby': {
      if (!country) return [];
      const seen = new Set<string>();
      return [...data.live, ...data.newest].filter((r) => r.host?.country === country && !data.hiddenNearby?.has(r.host_id) && !seen.has(r.id) && !!seen.add(r.id));
    }
    case 'new':
      return data.newest;
    default: {
      // Recommended rooms (AI) first, then the topics picked at sign-up, then by viewers.
      const rec = (r: Room) => data.recommended.get(r.id)?.score ?? -1;
      const liked = (r: Room) => (interests.includes(r.category) ? 1 : 0);
      return [...data.live].sort((a, b) => rec(b) - rec(a) || liked(b) - liked(a) || b.viewer_count - a.viewer_count);
    }
  }
}

/** Big left-aligned feed switcher (Bigo/Tango): the active feed is large and white, the rest smaller and grey. */
function FeedTabs({ value, onChange }: { value: Feed; onChange: (f: Feed) => void }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ flexShrink: 1 }} contentContainerStyle={{ alignItems: 'flex-end', gap: 14, paddingRight: 8 }}>
      {FEEDS.map((f) => {
        const on = f.id === value;
        return (
          <PressScale key={f.id} onPress={() => onChange(f.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} scaleTo={0.95} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: on ? fonts.bold : fonts.medium, fontSize: on ? 21 : 15, lineHeight: on ? 27 : 21 }} color={on ? c.text : c.textFaint}>{f.label}</Text>
          </PressScale>
        );
      })}
    </ScrollView>
  );
}

/** Compact category chip for the strip under the feed tabs. */
function SmallChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} scaleTo={0.94} hitSlop={{ top: 7, bottom: 7 }}
      style={{ height: 30, paddingHorizontal: 14, borderRadius: 15, justifyContent: 'center', backgroundColor: selected ? c.primary : c.glassFill, borderWidth: 1, borderColor: selected ? c.primary : c.glassEdge }}>
      <Text variant="caption" color={selected ? c.primaryText : c.textMuted} style={{ fontSize: 13, fontWeight: selected ? '700' : '500' }}>{label}</Text>
    </PressScale>
  );
}
