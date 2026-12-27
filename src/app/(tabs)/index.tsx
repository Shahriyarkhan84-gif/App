import { useAuth } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';

import { eventPhase, fetchEvents, fetchMyRegion } from '@/lib/events';
import { FeaturedGrid } from '@/components/PinnedProfiles';
import { GiftBoost } from '@/components/GiftBoost';
import { EventCarousel } from '@/components/HomeHero';
import { RoomCard } from '@/components/RoomCard';
import { LiveBell } from '@/components/FollowingLive';
import { useTabBarSpace } from '@/components/Menus';
import { FadeIn, PressScale, stagger } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { glassShadow, LargeTitleHeader, PersonRow, Row, Screen, Text } from '@/components/ui';
import { hasFeature } from '@/lib/brand';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useContentWidth } from '@/lib/layout';
import { usePeopleSearch } from '@/lib/peopleSearch';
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

// live: top 60 by viewers (Popular). Following and New load their own lists, so smaller and newer
// rooms still show once more than 60 rooms are live.
type HomeData = { all: Room[]; live: Room[]; followingLive: Room[]; newest: Room[]; followed: Set<string>; recommended: Map<string, { reason: string | null; score: number }>; hiddenNearby: Set<string> };

export default function HomeScreen() {
  const tabSpace = useTabBarSpace();
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { profile } = useProfile();
  const { c, radius } = useTheme();
  const offline = useOffline();
  const width = useContentWidth();
  const [feed, setFeed] = useState<Feed>('popular');
  // Inline search right on Home: the icon expands into a text input here, no jump to Party
  // (owner, 18 Dec 2026: "Don't jump to party page ... home page search" — Party keeps its own
  // search box; both call the same usePeopleSearch so a person is found the same way either place.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<TextInput>(null);
  const people = usePeopleSearch(supabase, searchOpen ? searchQuery : '');
  const openSearch = () => { setSearchOpen(true); requestAnimationFrame(() => searchInputRef.current?.focus()); };
  const closeSearch = () => { setSearchOpen(false); setSearchQuery(''); };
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

  // Rooms going live/offline, new streams and gifts used to each be their own unfiltered
  // postgres_changes subscription here -- every phone with Home open, WAL-subscribed to the whole
  // rooms/streams/gifts tables. That dominated database load (confirmed: 55% of all query time in
  // production) and gets worse as concurrent users grow, not as the app gets busier in any one
  // room. A trigger-based broadcast (20261227030000_home_feed_broadcast.sql) now does the
  // filtering once in the database and fans a small message out on one shared topic instead.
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
  const refetchSoonRef = useRef(refetchSoon);
  useEffect(() => { refetchSoonRef.current = refetchSoon; });

  // A host who just got a gift moves to first place on Popular with an animation (owner, 9 Dec 2026).
  // Every gift arrives by realtime; changes are gathered and applied at most every 2 s so a busy room
  // can't make the grid jump on every single gift. A boost lasts 3 minutes.
  const [boosts, setBoosts] = useState<Map<string, number>>(() => new Map());
  const pendingBoosts = useRef<Map<string, number>>(new Map());
  const boostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (boostTimer.current) clearTimeout(boostTimer.current); }, []);
  const feedRef = useRef(feed);
  useEffect(() => { feedRef.current = feed; }, [feed]);
  const onGift = (roomId: string | undefined) => {
    if (feedRef.current !== 'popular' || !roomId || !liveIds.current.has(roomId)) return;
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
  };
  const onGiftRef = useRef(onGift);
  useEffect(() => { onGiftRef.current = onGift; });

  useEffect(() => {
    const ch = supabase
      .channel('home-feed', { config: { private: true } })
      .on('broadcast', { event: 'room_offline' }, ({ payload }) => {
        const id = (payload as { id?: string }).id;
        if (id && liveIds.current.has(id)) refetchSoonRef.current();
      })
      .on('broadcast', { event: 'stream_started' }, ({ payload }) => {
        const roomId = (payload as { room_id?: string }).room_id;
        if (roomId && !liveIds.current.has(roomId) && liveIds.current.size < LIVE_LIMIT) refetchSoonRef.current();
      })
      .on('broadcast', { event: 'gift' }, ({ payload }) => onGiftRef.current((payload as { room_id?: string }).room_id))
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [supabase]);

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

  // Event banner under the tabs (owner, 11 Dec 2026: a swipeable banner instead of the pull-down):
  // events running now first, then the next ones coming up.
  const { data: bannerEvents } = useFocusedAsync(async () => {
    if (!hasFeature('events')) return [];
    const region = await fetchMyRegion(supabase).catch(() => null);
    const events = await fetchEvents(supabase, region?.code ?? null);
    const live = events.filter((e) => eventPhase(e) === 'live');
    const upcoming = events.filter((e) => eventPhase(e) === 'upcoming').sort((x, y) => x.starts_at.localeCompare(y.starts_at));
    return [...live, ...upcoming].slice(0, 6);
  }, [], 'home-banner-events');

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
    <Screen>
      {/* Home header (iOS kit, Option A — owner's pick, 21 Dec 2026): the curved neon masthead and
          "Zynalive" wordmark are gone, same plain large-title shape as Settings/Party/Messages/Me.
          Search still opens right here on Home — no jump to Party (owner, 18 Dec) — as a row under
          the title instead of replacing it. */}
      <LargeTitleHeader
        title="Home"
        actions={[searchOpen
          ? { icon: 'close', label: 'Close search', onPress: closeSearch, expanded: true }
          : { icon: 'search', label: 'Search', onPress: openSearch, expanded: false }]}
        trailing={!searchOpen ? <LiveBell rooms={data ? data.followingLive : []} /> : undefined}
      />
      {searchOpen && (
        <View style={{ paddingHorizontal: GRID_PAD + 8, paddingTop: 4, maxWidth: 1100, width: '100%', alignSelf: 'center' }}>
          <TextInput
            ref={searchInputRef}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search someone by name or ID"
            placeholderTextColor={c.textFaint}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Search someone by name or ID"
            style={{ height: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: c.violetBorder, backgroundColor: c.surfaceRaised, color: c.text, paddingHorizontal: 16, fontSize: 15, fontFamily: fonts.regular }}
          />
        </View>
      )}
      {searchOpen && searchQuery.trim().length >= 2 && (
        <View style={{ paddingHorizontal: GRID_PAD + 8, paddingTop: 10, gap: 4, maxWidth: 1100, width: '100%', alignSelf: 'center' }}>
          {people.rows.map((p) => (
            <PersonRow key={p.id} person={p} onPress={() => { closeSearch(); router.push({ pathname: '/user/[id]', params: { id: p.id } }); }} />
          ))}
          {!people.pending && people.rows.length === 0 && (
            <Text variant="caption" muted style={{ paddingVertical: 12 }}>
              {people.failed ? "Couldn't search right now." : 'No matches. Try another name or an 8-digit ID.'}
            </Text>
          )}
        </View>
      )}
      <StateView state={state}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: GRID_PAD, paddingTop: GRID_GAP, paddingBottom: tabSpace + 32, gap: GRID_GAP, maxWidth: 1100, width: '100%', alignSelf: 'center' }}
          onScroll={showMore}
          scrollEventThrottle={32}
          onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; }}
          // A tall screen (tablet, web) may show a whole page without scrolling: fill it.
          onContentSizeChange={(_w, h) => nearEnd(viewHeight.current, h)}
        >
          <View style={{ paddingHorizontal: 4 }}><FeedTabs value={feed} onChange={setFeed} /></View>
          {/* The event and PK banners lead the feed, right under the tabs. */}
          {showBanners && (
            <>
              {hasFeature('events') && <EventCarousel events={bannerEvents ?? []} width={Math.min(width, 1100) - GRID_PAD * 2} />}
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
        backgroundColor: on ? c.primary : c.surface, borderWidth: 1, borderColor: on ? c.primary : c.border }}>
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
