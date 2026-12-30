import { useAuth } from '@clerk/clerk-expo';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Button, Row, Screen, Segmented, Text } from '@/components/ui';
import { CONNECTION_TABS, isConnectionTab, splitConnections, type ConnectionTab } from '@/lib/connections';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';

type Person = { id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number };

const LIMIT = 500;
const EMPTY: Record<ConnectionTab, { title: string; body: string }> = {
  friends: { title: 'No friends yet', body: 'When you and someone follow each other, they show up here.' },
  followers: { title: 'No followers yet', body: 'Go live or join a party room so people can find you.' },
  following: { title: 'You don’t follow anyone yet', body: 'Follow hosts you like to see when they go live.' },
};

/** Me → Friends · Followers · Following: your three lists, with Follow / Following on each person. */
export default function ConnectionsScreen() {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const offline = useOffline();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<ConnectionTab>(isConnectionTab(params.tab) ? params.tab : 'followers');
  // Follow changes made on this screen, shown at once (id -> now following?).
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const { data, error, loading, reload, loadedAt } = useFocusedAsync(async () => {
    const [followers, following] = await Promise.all([
      supabase.from('follows').select('follower_id').eq('followee_id', userId!).order('created_at', { ascending: false }).limit(LIMIT),
      supabase.from('follows').select('followee_id').eq('follower_id', userId!).order('created_at', { ascending: false }).limit(LIMIT),
    ]);
    if (followers.error) throw followers.error;
    if (following.error) throw following.error;
    const lists = splitConnections(
      (followers.data ?? []).map((r) => r.follower_id as string),
      (following.data ?? []).map((r) => r.followee_id as string),
    );
    const ids = [...new Set([...lists.followers, ...lists.following])];
    const people = new Map<string, Person>();
    for (let i = 0; i < ids.length; i += 200) {
      const r = await supabase.from('profiles').select('id,display_name,username,avatar_url,user_number,deleted_at').in('id', ids.slice(i, i + 200));
      if (r.error) throw r.error;
      for (const p of r.data ?? []) if (!(p as { deleted_at: string | null }).deleted_at) people.set(p.id, p as Person);
    }
    setChanged({});
    return { lists, people, following: new Set(lists.following) };
  }, [userId], 'connections');

  const rows = data ? data.lists[tab].map((id) => data.people.get(id)).filter((p): p is Person => !!p) : [];
  const isFollowing = (id: string) => changed[id] ?? data?.following.has(id) ?? false;

  const toggle = async (id: string) => {
    if (busy) return;
    const next = !isFollowing(id);
    setBusy(id);
    setChanged((m) => ({ ...m, [id]: next }));
    const { error: e } = next
      ? await supabase.from('follows').insert({ followee_id: id })
      : await supabase.from('follows').delete().eq('follower_id', userId!).eq('followee_id', id);
    if (e) setChanged((m) => ({ ...m, [id]: !next }));
    setBusy(null);
  };

  const counts = data ? { friends: data.lists.friends.length, followers: data.lists.followers.length, following: data.lists.following.length } : null;

  return (
    <Screen edges={['bottom']}>
      <View style={{ padding: 16, paddingBottom: 8, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Segmented options={CONNECTION_TABS.map((t) => ({ id: t.id, label: counts ? `${t.label} ${counts[t.id]}` : t.label }))} value={tab} onChange={setTab} />
      </View>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, loadedAt, isEmpty: () => rows.length === 0, empty: EMPTY[tab] })}>
        <FlatList
          data={rows}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, maxWidth: 640, width: '100%', alignSelf: 'center' }}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.divider, marginLeft: 60 }} />}
          renderItem={({ item: p }) => {
            const following = isFollowing(p.id);
            return (
              <Row gap={12} style={{ paddingVertical: 10 }}>
                <Pressable onPress={() => router.push({ pathname: '/user/[id]', params: { id: p.id } })} accessibilityRole="button" accessibilityLabel={`Open ${displayName(p)}`}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Avatar uri={p.avatar_url} name={displayName(p)} size={48} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontWeight: '600' }} numberOfLines={1}>{displayName(p)}</Text>
                    <Text variant="caption" muted>ID {p.user_number}</Text>
                  </View>
                </Pressable>
                <Button title={following ? 'Following' : tab === 'followers' ? 'Follow back' : 'Follow'} size="sm"
                  variant={following ? 'secondary' : 'primary'} loading={busy === p.id} onPress={() => void toggle(p.id)} />
              </Row>
            );
          }}
          ListFooterComponent={data && data.lists[tab].length >= LIMIT ? <Text variant="caption" muted style={{ textAlign: 'center', padding: 12 }}>Showing the newest {LIMIT}.</Text> : null}
        />
      </StateView>
    </Screen>
  );
}
