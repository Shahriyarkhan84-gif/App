import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { FlatList, Pressable, TextInput, View } from 'react-native';

import { LevelBadge, useLevelsOf } from '@/components/LevelBadge';
import { Avatar, Button, compactNumber, Row, Sheet, Text } from '@/components/ui';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts, liveColors as c } from '@/lib/theme';
import { displayName, type Room } from '@/lib/types';

type Tab = 'following' | 'all';

/**
 * PK button page, design A (owner, 13 Nov): a sheet over your live with a search box, Following /
 * All live tabs, and live hosts with their host level, title, viewers and an Invite button.
 */
export function PkInviteSheet({ visible, onClose, rooms, loading, inviting, onInvite }: {
  visible: boolean; onClose: () => void; rooms: Room[]; loading: boolean; inviting: string | null; onInvite: (roomId: string) => void;
}) {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab | null>(null);
  const extra = useAsync(async () => {
    if (!visible) return null;
    const [follows, setting] = await Promise.all([
      supabase.from('follows').select('followee_id').eq('follower_id', userId!),
      supabase.from('platform_settings').select('value').eq('key', 'pk_battle').maybeSingle(),
    ]);
    const seconds = Number((setting.data?.value as { duration_seconds?: number } | null)?.duration_seconds) || 180;
    return { following: new Set((follows.data ?? []).map((f) => f.followee_id)), minutes: Math.max(1, Math.round(seconds / 60)) };
  }, [visible, userId]);
  const levels = useLevelsOf(rooms.map((r) => r.host_id));

  const following = extra.data?.following ?? new Set<string>();
  const followedLive = rooms.filter((r) => following.has(r.host_id));
  // Following first when someone you follow is live; otherwise All live.
  const shown: Tab = tab ?? (followedLive.length ? 'following' : 'all');
  const q = query.trim().toLowerCase();
  const list = (shown === 'following' ? followedLive : rooms).filter((r) =>
    !q || [displayName(r.host), r.title, r.host?.username ?? ''].some((s) => s.toLowerCase().includes(q)));

  return (
    <Sheet visible={visible} onClose={onClose} title="PK battle" tone="live">
      <Text variant="bodySmall" color={c.textMuted} style={{ marginTop: -6 }}>
        Invite a host who is live now. {extra.data?.minutes ?? 3} minutes, gifts decide.
      </Text>
      <View style={{ justifyContent: 'center' }}>
        <Ionicons name="search" size={17} color={c.textFaint} style={{ position: 'absolute', left: 14, zIndex: 1 }} />
        <TextInput value={query} onChangeText={setQuery} placeholder="Search name or title" placeholderTextColor={c.textFaint}
          autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search live hosts"
          style={{ height: 42, borderRadius: 21, paddingLeft: 38, paddingRight: 14, color: c.text, fontFamily: fonts.regular, fontSize: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' }} />
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 22 }}>
        {([['following', `Following${followedLive.length ? ` · ${followedLive.length}` : ''}`], ['all', `All live · ${rooms.length}`]] as const).map(([id, label]) => {
          const on = shown === id;
          return (
            <Pressable key={id} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={6} style={{ gap: 5 }}>
              <Text color={on ? c.text : c.textFaint} style={{ fontSize: 14, fontWeight: on ? '700' : '500' }}>{label}</Text>
              <View style={{ width: 24, height: 3, borderRadius: 2, backgroundColor: on ? c.primary : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>
      <FlatList
        data={list}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 24 }}>
            {loading ? 'Loading…' : q ? 'No live host matches.' : shown === 'following' ? 'No one you follow is live right now.' : 'No other hosts are live right now.'}
          </Text>
        }
        renderItem={({ item }) => {
          const lv = levels.get(item.host_id);
          return (
            <Row style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
              <Avatar uri={item.host?.avatar_url} name={displayName(item.host)} size={46} ring="#7CC4FF" />
              <View style={{ flex: 1, gap: 3 }}>
                <Row gap={6}>
                  <Text variant="label" color={c.text} numberOfLines={1} style={{ flexShrink: 1, fontSize: 15 }}>{displayName(item.host)}</Text>
                  {lv && lv.host > 0 && <LevelBadge kind="host" level={lv.host} />}
                </Row>
                <Text variant="caption" color={c.textMuted} numberOfLines={1}>
                  {item.title} · <Ionicons name="eye-outline" size={11} color={c.textMuted} /> {compactNumber(item.viewer_count)}
                </Text>
              </View>
              <Button title="Invite" size="sm" loading={inviting === item.id} disabled={inviting !== null} onPress={() => onInvite(item.id)} style={{ minWidth: 78 }} />
            </Row>
          );
        }}
      />
    </Sheet>
  );
}
