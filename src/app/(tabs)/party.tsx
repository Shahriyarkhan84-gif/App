import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, TextInput, View } from 'react-native';

import { useTabBarSpace } from '@/components/Menus';
import { FadeIn, PressScale, stagger } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Button, compactNumber, glassShadow, Row, Screen, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { rpc, smartSearch } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { liveRoomsByIds } from '@/lib/smartSearch';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { categoryLabel, displayName, normalizeRooms, ROOM_SELECT, type Profile, type Room } from '@/lib/types';

type Mode = 'live' | 'voice' | 'video';

type Person = Pick<Profile, 'id' | 'user_number' | 'display_name' | 'username' | 'avatar_url' | 'country'>;

/** Party: voice and video party rooms first, then every live room; search people and Host IDs. */
export default function PartyScreen() {
  const tabSpace = useTabBarSpace();
  const supabase = useSupabase();
  const { c, radius } = useTheme();
  const offline = useOffline();
  const [query, setQuery] = useState('');
  // Home's search icon lands here with ?focus=1 (search lives on Party, not its own screen); open the
  // keyboard right away so the tap doesn't look like it just switched tabs for no reason (owner, 18 Dec).
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const searchRef = useRef<TextInput>(null);
  useEffect(() => { if (focus) searchRef.current?.focus(); }, [focus]);
  const [people, setPeople] = useState<{ q: string; rows: Person[]; failed?: boolean } | null>(null);
  // Smart search (by meaning, en/ur/hi): live rooms ranked by Pinecone; null when it isn't available.
  const [smart, setSmart] = useState<{ q: string; rooms: Room[] } | null>(null);
  const [starting, setStarting] = useState(false);
  const [modes, setModes] = useState<Map<string, Mode>>(new Map());
  // Who sits on each party room's seats (faces shown on the room card); empty if it fails.
  const [seated, setSeated] = useState<Map<string, SeatFace[]>>(new Map());

  const rooms = useFocusedAsync<Room[]>(async () => {
    const { data, error } = await supabase.from('rooms').select(ROOM_SELECT).eq('status', 'live').order('viewer_count', { ascending: false }).limit(60);
    if (error) throw error;
    // Party mode is fetched on its own (for exactly these rooms) so the list still loads without it.
    const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
    const modeRows = ids.length ? await supabase.from('rooms').select('id,mode').in('id', ids) : { data: [] };
    const byId = new Map(((modeRows.data ?? []) as { id: string; mode: Mode }[]).map((r) => [r.id, r.mode]));
    setModes(byId);
    const partyIds = ids.filter((id) => (byId.get(id) ?? 'live') !== 'live');
    const seatRows = partyIds.length
      ? await supabase.from('room_seats').select('room_id,seat,user_id,profile:profiles(display_name,username,avatar_url)').in('room_id', partyIds).not('user_id', 'is', null).order('seat')
      : { data: [] };
    const faces = new Map<string, SeatFace[]>();
    for (const r of (seatRows.data ?? []) as unknown as { room_id: string; user_id: string; profile: SeatFace['profile'] | SeatFace['profile'][] }[]) {
      const list = faces.get(r.room_id) ?? [];
      list.push({ user_id: r.user_id, profile: Array.isArray(r.profile) ? r.profile[0] ?? null : r.profile });
      faces.set(r.room_id, list);
    }
    setSeated(faces);
    const list = normalizeRooms(data);
    // Parties first, then the rest by viewers.
    return [...list].sort((a, b) => Number((byId.get(b.id) ?? 'live') !== 'live') - Number((byId.get(a.id) ?? 'live') !== 'live'));
  }, [], 'party-tab');

  // Pick the party type, then finish the usual Go live steps (title, cover, verification).
  const startParty = async (mode: Mode) => {
    setStarting(false);
    try {
      await rpc(supabase, 'set_room_mode', { p_mode: mode });
      router.push('/create');
    } catch (e) {
      // Not a host yet: Go live is where hosting starts; the party type is picked again after.
      if (errorCode(e) === 'not_a_host') router.push('/create');
      else Alert.alert('Could not start a party', friendlyError(e));
    }
  };

  // People search by name, @username, or 8-digit ID (the same number is their Host ID).
  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      let rows: Person[] = [];
      let failed = false;
      if (/^\d{8}$/.test(q)) {
        const { data, error } = await supabase.from('profiles').select('id,user_number,display_name,username,avatar_url,country')
          .eq('user_number', Number(q)).is('deleted_at', null).limit(1);
        if (error) failed = true;
        rows = (data ?? []) as Person[];
      } else {
        // Characters that would break the filter syntax are dropped; too short a term searches nothing.
        const term = q.replace(/[%_,()@*.:"\\]/g, ' ').trim();
        if (term.length >= 2) {
          const { data, error } = await supabase.from('profiles').select('id,user_number,display_name,username,avatar_url,country')
            .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`).is('deleted_at', null).limit(10);
          if (error) failed = true;
          rows = (data ?? []) as Person[];
        }
      }
      if (!cancelled) setPeople({ q, rows, failed });
    }, 300);
    // Rooms by meaning, alongside the exact-word matches below; quietly skipped if it fails.
    const ts = setTimeout(async () => {
      try {
        const { results } = await smartSearch(supabase, { q, limit: 20 });
        const found = await liveRoomsByIds(supabase, results.map((h) => h.id));
        if (!cancelled) setSmart({ q, rooms: found });
      } catch {
        if (!cancelled) setSmart(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearTimeout(ts);
    };
  }, [q, supabase]);

  const searching = q.length >= 2;
  const needle = q.toLowerCase();
  const wordMatches = (rooms.data ?? []).filter((r) =>
    !searching || [r.title, r.category, displayName(r.host)].some((s) => s.toLowerCase().includes(needle)),
  );
  // Smart matches first (best meaning first), then exact-word matches it didn't already find.
  const smartRooms = searching && smart?.q === q ? smart.rooms : [];
  const smartIds = new Set(smartRooms.map((r) => r.id));
  const matchingRooms = [...smartRooms, ...wordMatches.filter((r) => !smartIds.has(r.id))];
  const matchingPeople = searching && people?.q === q ? people.rows : [];

  const state = resolveState({
    offline, loading: rooms.loading, error: rooms.error, data: rooms.data, onRetry: rooms.reload,
    isEmpty: () => matchingRooms.length === 0 && matchingPeople.length === 0 && !(searching && people?.q !== q),
    empty: searching
      ? (people?.failed ? { title: "Couldn't search right now", body: 'Check your connection and try again.' } : { title: 'No matches', body: 'Try another name or an 8-digit ID.' })
      : { title: 'No rooms are live', body: 'Start your own and invite your fans.' },
  });

  return (
    <Screen>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, gap: 14 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="display">Party</Text>
          <Button title="Start a party" size="sm" icon={<Ionicons name="add" size={18} color={c.primaryText} />} onPress={() => setStarting(true)} />
        </Row>
        <View style={{ justifyContent: 'center' }}>
          <Ionicons name="search" size={18} color={c.textFaint} style={{ position: 'absolute', left: 16, zIndex: 1 }} />
          <TextInput
            ref={searchRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Search rooms, people or ID"
            placeholderTextColor={c.textFaint}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Search rooms, people or ID"
            style={{ height: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: c.violetBorder, backgroundColor: c.surfaceRaised, color: c.text, paddingLeft: 42, paddingRight: 16, fontSize: 15, fontFamily: fonts.regular }}
          />
        </View>
      </View>

      <StateView state={state}>
        <FlatList
          data={matchingRooms}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: tabSpace + 24 }}
          refreshControl={<RefreshControl refreshing={rooms.loading && !!rooms.data} onRefresh={rooms.reload} tintColor={c.text} />}
          ListHeaderComponent={
            matchingPeople.length > 0 ? (
              <View style={{ gap: 4, marginBottom: 8 }}>
                <Text variant="h3">People</Text>
                {matchingPeople.map((p) => (
                  <Pressable key={p.id} onPress={() => router.push({ pathname: '/user/[id]', params: { id: p.id } })} accessibilityRole="button">
                    <Row style={{ paddingVertical: 8 }}>
                      <Avatar uri={p.avatar_url} name={displayName(p)} />
                      <View style={{ flex: 1 }}>
                        <Text variant="label">{displayName(p)}</Text>
                        <Text variant="caption" faint>{[`ID ${p.user_number}`, p.username && `@${p.username}`, p.country].filter(Boolean).join(' · ')}</Text>
                      </View>
                    </Row>
                  </Pressable>
                ))}
                {matchingRooms.length > 0 && <Text variant="h3" style={{ marginTop: 8 }}>Rooms</Text>}
              </View>
            ) : null
          }
          renderItem={({ item, index }) => (
            <FadeIn delay={stagger(index, 50)}>
              <PartyRow room={item} mode={modes.get(item.id) ?? 'live'} faces={seated.get(item.id) ?? []} />
            </FadeIn>
          )}
        />
      </StateView>

      <Sheet visible={starting} onClose={() => setStarting(false)} title="Start a party">
        {([
          { mode: 'voice', icon: 'mic', title: 'Voice party', body: 'Audio only · you + up to 8 guests on seats' },
          { mode: 'video', icon: 'videocam', title: 'Video party', body: 'Cameras on · you + up to 5 guests' },
          { mode: 'live', icon: 'radio', title: 'Solo live', body: 'Just you on camera' },
        ] as const).map((o) => (
          <PressScale key={o.mode} scaleTo={0.98} haptic onPress={() => startParty(o.mode)} accessibilityRole="button" accessibilityLabel={o.title}>
            <Row style={{ padding: 14, borderRadius: radius[12], backgroundColor: c.surface, borderWidth: 1, borderColor: c.glassBorder, ...glassShadow }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={o.icon} size={22} color={c.primaryText} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="label">{o.title}</Text>
                <Text variant="caption" muted>{o.body}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
            </Row>
          </PressScale>
        ))}
      </Sheet>
    </Screen>
  );
}

type SeatFace = { user_id: string; profile: { display_name: string | null; username: string | null; avatar_url: string | null } | null };

const MODE_TAG: Record<Mode, { label: string; icon: 'mic' | 'people' | 'radio' }> = {
  voice: { label: 'Audio', icon: 'mic' },
  video: { label: 'Multi', icon: 'people' },
  live: { label: 'Live', icon: 'radio' },
};

/** Party design B (13 Nov): one wide card per room — type tag and head count, title, then who is on the seats. */
function PartyRow({ room, mode, faces }: { room: Room; mode: Mode; faces: SeatFace[] }) {
  const { c, radius } = useTheme();
  const host = displayName(room.host);
  const tag = MODE_TAG[mode];
  const tagColor = mode === 'voice' ? c.success : mode === 'video' ? c.primary : c.live;
  // The host first, then up to four seated guests; empty seats are grey dots on party rooms.
  const people = [{ key: 'host', uri: room.host?.avatar_url, name: host }, ...faces.slice(0, 4).map((f) => ({ key: f.user_id, uri: f.profile?.avatar_url, name: displayName(f.profile) }))];
  const empty = mode === 'live' ? 0 : Math.max(0, 5 - people.length);
  return (
    <PressScale
      scaleTo={0.98}
      onPress={() => (mode === 'live'
        ? router.push({ pathname: '/live/[roomId]', params: { roomId: room.id } })
        : router.push({ pathname: '/party/[roomId]', params: { roomId: room.id } }))}
      accessibilityRole="button"
      accessibilityLabel={`Join ${room.title}, ${tag.label.toLowerCase()} room hosted by ${host}, ${room.viewer_count} in room`}
      style={{ padding: 14, gap: 8, borderRadius: radius[12], backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}
    >
      <Row gap={8}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: tagColor, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 }}>
          <Ionicons name={tag.icon} size={10} color="#FFFFFF" />
          <Text variant="caption" color="#FFFFFF" style={{ fontSize: 11, fontWeight: '700' }}>{tag.label}</Text>
        </View>
        <Text variant="caption" faint>{compactNumber(room.viewer_count)} in room</Text>
        <View style={{ flex: 1 }} />
        <Text variant="caption" faint numberOfLines={1} style={{ flexShrink: 1 }}>{categoryLabel(room.category)}</Text>
      </Row>
      <Text variant="h3" numberOfLines={1} style={{ fontSize: 16 }}>{room.title}</Text>
      <Row gap={0}>
        {people.map((p, i) => (
          <View key={p.key} style={{ marginLeft: i ? -6 : 0, borderRadius: 14, borderWidth: 2, borderColor: c.surface }}>
            <Avatar uri={p.uri} name={p.name} size={26} />
          </View>
        ))}
        {Array.from({ length: empty }, (_, i) => (
          <View key={`e${i}`} style={{ marginLeft: -6, width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: c.surface, backgroundColor: c.surfaceRaised }} />
        ))}
        <Text variant="caption" muted numberOfLines={1} style={{ marginLeft: 8, flexShrink: 1 }}>Host {host}</Text>
      </Row>
    </PressScale>
  );
}
