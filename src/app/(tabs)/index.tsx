import { useAuth } from '@clerk/clerk-expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Platform, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';

import { eventPhase, fetchEvents, fetchMyRegion } from '@/lib/events';
import { FeaturedGrid } from '@/components/PinnedProfiles';
import { GiftBoost } from '@/components/GiftBoost';
import { type FloorHint, SECOND_FLOOR_HEIGHT, SecondFloor } from '@/components/HomeHero';
import { RoomCard } from '@/components/RoomCard';
import { LiveBell } from '@/components/FollowingLive';
import { useTabBarSpace } from '@/components/Menus';
import { FadeIn, PressScale, stagger } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { glassShadow, IconButton, Row, Screen, Text } from '@/components/ui';
import { hasFeature } from '@/lib/brand';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useContentWidth } from '@/lib/layout';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { categoryLabel, normalizeRooms, ROOM_SELECT, type Room, roomHref } from '@/lib/types';

/** Live rooms fetched for Home; Popular, Following, Nearby and New are all cut from this list. */
const LIVE_LIMIT = 200;

type Feed = 'following' | 'popular' | 'nearby' | 'new';
const FEEDS: { id: Feed; label: string }[] = [
  { id: 'popular', label: 'Popular' },
  { id: 'following', label: 'Following' },
  { id: 'nearby', label: 'Nearby' },
  { id: 'new', label: 'New' },
];
/** Cards drawn at first; more are added as you scroll, so cheap phones never lay out every live at once. */
const PAGE = 24;
/** Bigo-style dense grid: thin outer padding and gaps. */
const GRID_PAD = 8;
const GRID_GAP = 6;
/** Scroll position that hides the second floor, and how far it must be pulled to open on release. */
const FLOOR_HIDE = SECOND_FLOOR_HEIGHT + GRID_GAP;
const FLOOR_OPEN_AT = FLOOR_HIDE * 0.5;

// live: top 60 by viewers (Popular). Following and New load their own lists, so smaller and newer
// rooms still show once more than 60 rooms are live.
type HomeData = { all: Room[]; live: Room[]; followingLive: Room[]; newest: Room[]; followed: Set<string>; recommended: Map<string, { reason: string | null; score: number }>; hiddenNearby: Set<string> };

export default function HomeScreen() {
  const tabSpace = useTabBarSpace();
  const insets = useSafeAreaInsets();
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { profile } = useProfile();
  const { c } = useTheme();
  const offline = useOffline();
  const width = useContentWidth();
  const [feed, setFeed] = useState<Feed>('popular');
  // Home design A (13 Nov) has no category chips: every category shows.
  const category: string = 'all';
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

  // A host who just got a gift moves to first place on Popular with an animation (owner, 9 Dec 2026).
  // Every gift arrives by realtime; changes are gathered and applied at most every 2 s so a busy room
  // can't make the grid jump on every single gift. A boost lasts 3 minutes.
  const [boosts, setBoosts] = useState<Map<string, number>>(() => new Map());
  const pendingBoosts = useRef<Map<string, number>>(new Map());
  const boostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (boostTimer.current) clearTimeout(boostTimer.current); }, []);
  useRealtime('gifts', undefined, (p) => {
    const roomId = (p.new as { room_id?: string }).room_id;
    if (!roomId || !liveIds.current.has(roomId)) return;
    pendingBoosts.current.set(roomId, Date.now());
    if (boostTimer.current) return;
    boostTimer.current = setTimeout(() => {
      boostTimer.current = null;
      const fresh = pendingBoosts.current;
      pendingBoosts.current = new Map();
      setBoosts((old) => {
        const next = new Map<string, number>();
        const cutoff = Date.now() - 180_000;
        for (const [id, at] of old) if (at > cutoff) next.set(id, at);
        for (const [id, at] of fresh) next.set(id, at);
        return next;
      });
    }, 2000);
  }, feed === 'popular', 'INSERT');

  const picked = data ? pickFeed(data, feed, profile?.country ?? null) : [];
  const boosted = feed === 'popular' && boosts.size > 0
    ? [...picked].sort((a, b) => (boosts.get(b.id) ?? 0) - (boosts.get(a.id) ?? 0))
    : picked;
  const allRooms = data ? boosted.filter((r) => category === 'all' || r.category === category) : [];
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

  // Second floor: pulled more than halfway down, releasing keeps the banner open (tap opens the event,
  // swipe up closes it); less, it tucks away.
  // The event shown on the second floor: the one running now, else the next one coming up.
  const { data: floorEvent } = useFocusedAsync(async () => {
    if (!hasFeature('events')) return null;
    const region = await fetchMyRegion(supabase).catch(() => null);
    const events = await fetchEvents(supabase, region?.code ?? null);
    return events.find((e) => eventPhase(e) === 'live')
      ?? events.filter((e) => eventPhase(e) === 'upcoming').sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null;
  }, [], 'home-floor-event');
  const scrollRef = useRef<ScrollView>(null);
  const placed = useRef(false);
  const contentHeight = useRef(0);
  const [floorHidden, setFloorHidden] = useState(false);
  // Tuck the second floor away once the screen and content heights are known (a phone measures the
  // content before the screen, so trying earlier could only scroll part of the way).
  const placeFloor = () => {
    if (placed.current || viewHeight.current <= 0 || contentHeight.current < viewHeight.current + FLOOR_HIDE) return;
    placed.current = true;
    scrollRef.current?.scrollTo({ y: FLOOR_HIDE, animated: false });
    requestAnimationFrame(() => setFloorHidden(true));
  };
  // Never leave Home blank if measuring fails for any reason.
  useEffect(() => { const t = setTimeout(() => setFloorHidden(true), 1500); return () => clearTimeout(t); }, []);
  const [viewH, setViewH] = useState(0);
  // 'pull' while hidden or being pulled, 'release' past the line, 'open' once it stays on screen.
  const [floorHint, setFloorHint] = useState<FloorHint>('pull');
  const floorOpen = useRef(false);
  const dragging = useRef(false);
  const showFloor = () => {
    floorOpen.current = true;
    setFloorHint('open');
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };
  const hideFloor = () => {
    floorOpen.current = false;
    setFloorHint('pull');
    scrollRef.current?.scrollTo({ y: FLOOR_HIDE, animated: true });
  };
  // A drag that ends on the banner is not a tap (the web would otherwise open the page on release).
  const openFloor = () => {
    if (moved.current) { moved.current = false; return; }
    router.push(floorEvent ? `/events/${floorEvent.id}` : '/events');
  };
  // Coming back from the event page, the banner slides up out of sight instead of vanishing.
  useFocusEffect(useCallback(() => {
    if (!floorOpen.current) return;
    const t = setTimeout(hideFloor, 350);
    return () => clearTimeout(t);
  }, []));
  // The web has no drag-end or momentum-end events, so it watches touches and waits for scrolling to stop.
  const lastY = useRef(0);
  const startY = useRef(0);
  const moved = useRef(false);
  const touched = useRef(false);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (idle.current) clearTimeout(idle.current); }, []);
  const settleWhenIdle = () => {
    if (Platform.OS !== 'web') return;
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => {
      if (dragging.current) return;
      if (touched.current) { touched.current = false; settleFloor(lastY.current); }
      else onSettleAt(lastY.current);
    }, 160);
  };
  const webTouch = Platform.OS === 'web' ? {
    onTouchStart: () => { dragging.current = true; touched.current = true; moved.current = false; startY.current = lastY.current; },
    onTouchEnd: () => { dragging.current = false; settleWhenIdle(); },
    onTouchCancel: () => { dragging.current = false; settleWhenIdle(); },
  } : {};
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    lastY.current = y;
    if (Platform.OS === 'web' && dragging.current && Math.abs(y - startY.current) > 6) moved.current = true;
    settleWhenIdle();
    if (dragging.current && !floorOpen.current) {
      const hint: FloorHint = y < FLOOR_OPEN_AT ? 'release' : 'pull';
      if (hint !== floorHint) setFloorHint(hint);
    }
    // Scrolled the feed past the banner: it is closed.
    if (floorOpen.current && y >= FLOOR_HIDE) { floorOpen.current = false; setFloorHint('pull'); }
    showMore(e);
  };
  // Let go past the line: the banner stays open. Otherwise it slides back up.
  const settleFloor = (y: number) => {
    if (y >= FLOOR_HIDE) return;
    if (y < FLOOR_OPEN_AT) showFloor(); else hideFloor();
  };
  const onEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    dragging.current = false;
    settleFloor(e.nativeEvent.contentOffset.y);
  };
  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => onSettleAt(e.nativeEvent.contentOffset.y);
  function onSettleAt(y: number) {
    if (y >= FLOOR_HIDE) return;
    // A fling up the feed must not open the banner by itself; an open banner settles fully open.
    if (floorOpen.current && y < FLOOR_OPEN_AT) { if (y > 1) showFloor(); } else hideFloor();
  }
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
      {list.map((r, j) => {
        const card = (
          <RoomCard
            room={r}
            width={cardWidth}
            reason={feed === 'popular' ? data?.recommended.get(r.id)?.reason : null}
            rank={feed === 'popular' && category === 'all' ? topRank(r.id) : undefined}
          />
        );
        const at = feed === 'popular' ? boosts.get(r.id) : undefined;
        return (
          <FadeIn key={`${feed}-${category}-${r.id}`} delay={stagger(offset + j, 30, 150)} duration={250} from={12}>
            {at ? <GiftBoost at={at}>{card}</GiftBoost> : card}
          </FadeIn>
        );
      })}
    </View>
  );


  return (
    <Screen edges={[]}>
      {/* Bigo style (owner, 9 Dec): the header is a thin strip of the hidden event banner's colour, with
          a curved gold edge; the banner itself stays fully hidden until you pull down. */}
      <View style={{ borderBottomLeftRadius: 36, borderBottomRightRadius: 36, overflow: 'hidden', borderBottomWidth: 3, borderColor: '#FFC24B' }}>
        <LinearGradient colors={['#0C4A6E', '#0369A1', '#0284C7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
        <Row style={{ justifyContent: 'space-between', paddingTop: insets.top + 4, paddingBottom: 10, paddingHorizontal: GRID_PAD + 8, maxWidth: 1100, width: '100%', alignSelf: 'center' }}>
          <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 26, lineHeight: 32 }}>Zynalive</Text>
          <Row gap={4}>
            {hasFeature('partyRooms') && <IconButton icon="search" label="Search" bg="transparent" color="#FFC24B" onPress={() => router.push('/party')} />}
            <LiveBell rooms={data ? data.followingLive : []} color="#FFC24B" />
          </Row>
        </Row>
      </View>
      <StateView state={state}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ paddingHorizontal: GRID_PAD, paddingBottom: tabSpace + 32, gap: GRID_GAP, maxWidth: 1100, width: '100%', alignSelf: 'center',
            // Always tall enough to hide the second floor above the top of the screen.
            minHeight: viewH + FLOOR_HIDE }}
          onScroll={onScroll}
          scrollEventThrottle={32}
          {...webTouch}
          onScrollBeginDrag={() => { dragging.current = true; }}
          onScrollEndDrag={onEndDrag}
          onMomentumScrollEnd={onSettle}
          // Hidden until the banner is tucked away, so it never flashes or stays half visible.
          style={{ opacity: floorHidden ? 1 : 0 }}
          onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; setViewH(e.nativeEvent.layout.height); placeFloor(); }}
          // A tall screen (tablet, web) may show a whole page without scrolling: fill it.
          onContentSizeChange={(_w, h) => {
            contentHeight.current = h;
            placeFloor();
            nearEnd(viewHeight.current, h);
          }}
        >
          {/* The "second floor" (owner, 9 Dec, Bigo style): hidden above the feed; pull down to reveal, release to open. */}
          <Pressable onPress={openFloor} accessibilityRole="button" accessibilityLabel={floorEvent ? `Open ${floorEvent.title}` : 'Open events'} style={{ marginHorizontal: -GRID_PAD }}>
            <SecondFloor event={floorEvent ?? null} hint={floorHint} />
          </Pressable>
          <View style={{ paddingHorizontal: 4 }}><FeedTabs value={feed} onChange={setFeed} /></View>
          {/* The event and PK banners lead the feed, right under the tabs. */}
          {showBanners && (
            <>
              {hasFeature('pkBattles') && <FadeIn><PkBattleBanner room={battleRoom} /></FadeIn>}
            </>
          )}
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
              {grid(rooms, 0)}
              {/* The featured IDs keep Home full below the lives. */}
              {showBanners && <FeaturedGrid width={cardWidth} refreshKey={data} hideLive />}
            </>
          )}
        </ScrollView>
      </StateView>
    </Screen>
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

function pickFeed(data: HomeData, feed: Feed, country: string | null): Room[] {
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
      // Recommended rooms (AI) first, then by viewers.
      const rec = (r: Room) => data.recommended.get(r.id)?.score ?? -1;
      return [...data.live].sort((a, b) => rec(b) - rec(a) || b.viewer_count - a.viewer_count);
    }
  }
}

/** Feed tabs (Home S3, owner's Canva pick): rounded pills; the chosen one is solid blue. Party opens the Party tab. */
function FeedTabs({ value, onChange }: { value: Feed; onChange: (f: Feed) => void }) {
  const { c } = useTheme();
  const tab = (key: string, label: string, on: boolean, onPress: () => void) => (
    <PressScale key={key} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }} scaleTo={0.95}
      style={{ minHeight: 40, minWidth: 86, paddingHorizontal: 16, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
        backgroundColor: on ? c.primary : '#E0F2FE', borderWidth: 1, borderColor: on ? c.primary : '#BAE6FD' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 }} color={on ? c.primaryText : c.text}>{label}</Text>
    </PressScale>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: 8, paddingRight: 8, paddingVertical: 4 }}>
      {FEEDS.map((f) => tab(f.id, f.label, f.id === value, () => onChange(f.id)))}
      {hasFeature('partyRooms') && tab('party', 'Party', false, () => router.push('/party'))}
    </ScrollView>
  );
}
