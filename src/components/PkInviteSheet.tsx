import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LevelBadge, useLevelsOf } from '@/components/LevelBadge';
import { Avatar, Button, compactNumber, Row, Text, type IconName } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts, liveColors as c } from '@/lib/theme';
import { displayName, type Room } from '@/lib/types';

type Tab = 'friends' | 'agency';
type Past = { id: string; room_a_id: string; room_b_id: string; score_a: number; score_b: number; winner_room_id: string | null; ended_at: string | null };

/**
 * PK sheet (owner, 14 Nov: laid out like the reference, in Zynalive's own glass look): history and
 * rules at the top, 1v1 / Team / Multi PK modes (only 1v1 exists today), Random PK, then Friends or
 * Agency hosts who are live, and suggestions — each with host and wealth level and Invite.
 */
export function PkInviteSheet({ visible, onClose, rooms, loading, inviting, onInvite, myRoomId }: {
  visible: boolean; onClose: () => void; rooms: Room[]; loading: boolean; inviting: string | null; onInvite: (roomId: string) => void; myRoomId?: string | null;
}) {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const [tab, setTab] = useState<Tab>('friends');
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState(false);

  const extra = useAsync(async () => {
    if (!visible) return null;
    const [mine, theirs, myHost, setting] = await Promise.all([
      supabase.from('follows').select('followee_id').eq('follower_id', userId!),
      supabase.from('follows').select('follower_id').eq('followee_id', userId!),
      supabase.from('hosts').select('agency_id').eq('user_id', userId!).maybeSingle(),
      supabase.from('platform_settings').select('value').eq('key', 'pk_battle').maybeSingle(),
    ]);
    const followsMe = new Set((theirs.data ?? []).map((f) => f.follower_id));
    // Friends: you follow each other.
    const friends = new Set((mine.data ?? []).map((f) => f.followee_id).filter((id) => followsMe.has(id)));
    const agencyId = (myHost.data as { agency_id?: string | null } | null)?.agency_id ?? null;
    const agencyHosts = agencyId
      ? new Set(((await supabase.from('hosts').select('user_id').eq('agency_id', agencyId)).data ?? []).map((h) => h.user_id))
      : null;
    const seconds = Number((setting.data?.value as { duration_seconds?: number } | null)?.duration_seconds) || 180;
    return { friends, agencyHosts, minutes: Math.max(1, Math.round(seconds / 60)) };
  }, [visible, userId]);

  const past = useAsync(async () => {
    if (!history || !myRoomId) return [] as (Past & { opponent: Room['host'] | null })[];
    const { data } = await supabase.from('pk_battles').select('id,room_a_id,room_b_id,score_a,score_b,winner_room_id,ended_at')
      .or(`room_a_id.eq.${myRoomId},room_b_id.eq.${myRoomId}`).eq('status', 'ended').order('ended_at', { ascending: false }).limit(30);
    const rows = (data ?? []) as Past[];
    const others = [...new Set(rows.map((b) => (b.room_a_id === myRoomId ? b.room_b_id : b.room_a_id)))];
    const { data: rs } = others.length
      ? await supabase.from('rooms').select('id,hostRow:hosts(profile:profiles(id,display_name,username,avatar_url))').in('id', others)
      : { data: [] };
    type Raw = { id: string; hostRow: { profile: Room['host'] } | { profile: Room['host'] }[] | null };
    const byRoom = new Map(((rs ?? []) as unknown as Raw[]).map((r) => {
      const h = Array.isArray(r.hostRow) ? r.hostRow[0] : r.hostRow;
      return [r.id, h?.profile ?? null] as const;
    }));
    return rows.map((b) => ({ ...b, opponent: byRoom.get(b.room_a_id === myRoomId ? b.room_b_id : b.room_a_id) ?? null }));
  }, [history, myRoomId]);

  const levels = useLevelsOf(rooms.map((r) => r.host_id));
  const q = query.trim().toLowerCase();
  const matches = (r: Room) => !q || [displayName(r.host), r.title, r.host?.username ?? ''].some((s) => s.toLowerCase().includes(q));
  const group = tab === 'friends' ? extra.data?.friends : extra.data?.agencyHosts;
  const top = rooms.filter((r) => group?.has(r.host_id) && matches(r));
  const suggestions = rooms.filter((r) => !group?.has(r.host_id) && matches(r));

  const random = () => {
    if (!rooms.length) return Alert.alert('No one to match', 'No other hosts are live right now. Try again in a minute.');
    onInvite(rooms[Math.floor(Math.random() * rooms.length)].id);
  };
  const rules = () => Alert.alert('How PK works', `Two hosts battle for ${extra.data?.minutes ?? 3} minutes. Gifts sent to each side add to its score; the higher score wins. Invite a host who is live, or press Random PK.`);
  const soon = (label: string) => Alert.alert(label, `${label} is coming soon. 1v1 PK works today.`);

  const row = (r: Room) => {
    const lv = levels.get(r.host_id);
    return (
      <Row key={r.id} style={{ paddingVertical: 10 }}>
        <View>
          <Avatar uri={r.host?.avatar_url} name={displayName(r.host)} size={50} />
          <View style={{ position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: c.live, borderWidth: 2, borderColor: '#0E131A', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="radio" size={9} color="#FFFFFF" />
          </View>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="label" color={c.text} numberOfLines={1} style={{ fontSize: 15 }}>{displayName(r.host)}</Text>
          <Row gap={6}>
            {lv && lv.host > 0 && <LevelBadge kind="host" level={lv.host} />}
            {lv && lv.wealth > 0 && <LevelBadge kind="wealth" level={lv.wealth} />}
            <Text variant="caption" color={c.textMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
              <Ionicons name="eye-outline" size={11} color={c.textMuted} /> {compactNumber(r.viewer_count)}
            </Text>
          </Row>
        </View>
        <Button title="Invite" size="sm" loading={inviting === r.id} disabled={inviting !== null} onPress={() => onInvite(r.id)} style={{ minWidth: 84 }} />
      </Row>
    );
  };

  const modes: { key: string; label: string; icon: IconName; ready: boolean }[] = [
    { key: '1v1', label: '1v1 PK', icon: 'flash', ready: true },
    { key: 'team', label: 'Team PK', icon: 'people', ready: false },
    { key: 'multi', label: 'Multi PK', icon: 'grid', ready: false },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityLabel="Close" />
      <SafeAreaView edges={['bottom']} style={{ height: '78%', borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', backgroundColor: '#0E131A', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' }}>
        <LinearGradient colors={['rgba(47,127,228,0.32)', 'rgba(20,184,166,0.10)', 'rgba(14,19,26,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 0.6 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 320 }} pointerEvents="none" />
        {/* Header: history · rules · title · close */}
        <Row style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 }}>
          <Pressable onPress={() => setHistory((h) => !h)} accessibilityRole="button" accessibilityLabel={history ? 'Back' : 'PK history'} hitSlop={8}>
            <Ionicons name={history ? 'arrow-back' : 'time-outline'} size={26} color={c.text} />
          </Pressable>
          <Row gap={6} style={{ flex: 1, justifyContent: 'center' }}>
            <Text color={c.text} style={{ fontSize: 24, lineHeight: 30, fontWeight: '900', fontStyle: 'italic' }}>{history ? 'PK history' : 'PK'}</Text>
            {!history && (
              <Pressable onPress={rules} accessibilityRole="button" accessibilityLabel="How PK works" hitSlop={8}>
                <Ionicons name="help-circle-outline" size={20} color={c.textMuted} />
              </Pressable>
            )}
          </Row>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
            <Ionicons name="close" size={28} color={c.text} />
          </Pressable>
        </Row>

        {history ? (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 24 }}>
            {(past.data ?? []).length === 0 && (
              <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 32 }}>{past.loading ? 'Loading…' : 'No PK battles yet.'}</Text>
            )}
            {(past.data ?? []).map((b) => {
              const mineA = b.room_a_id === myRoomId;
              const my = mineA ? b.score_a : b.score_b;
              const their = mineA ? b.score_b : b.score_a;
              const result = !b.winner_room_id ? 'Draw' : b.winner_room_id === myRoomId ? 'Won' : 'Lost';
              const col = result === 'Won' ? c.success : result === 'Lost' ? c.danger : c.textMuted;
              return (
                <Row key={b.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
                  <Avatar uri={b.opponent?.avatar_url} name={displayName(b.opponent)} size={42} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label" color={c.text} numberOfLines={1}>vs {displayName(b.opponent)}</Text>
                    <Text variant="caption" color={c.textMuted}>{b.ended_at ? new Date(b.ended_at).toLocaleString() : ''}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text variant="label" color={col}>{result}</Text>
                    <Text variant="caption" color={c.textMuted}>{compactNumber(my)} : {compactNumber(their)}</Text>
                  </View>
                </Row>
              );
            })}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 24, gap: 14 }} keyboardShouldPersistTaps="handled">
            {/* Modes */}
            <Row gap={10}>
              {modes.map((m) => {
                const on = m.key === '1v1';
                return (
                  <Pressable key={m.key} onPress={() => (m.ready ? undefined : soon(m.label))} accessibilityRole="button" accessibilityState={{ selected: on, disabled: !m.ready }}
                    style={{ flex: 1, alignItems: 'center', gap: 8, paddingVertical: 16, borderRadius: 18, backgroundColor: on ? 'rgba(47,127,228,0.22)' : 'rgba(255,255,255,0.07)', borderWidth: on ? 2 : 1, borderColor: on ? '#7CC4FF' : 'rgba(255,255,255,0.16)', opacity: m.ready ? 1 : 0.7 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primary : 'rgba(255,255,255,0.10)' }}>
                      <Ionicons name={m.icon} size={22} color={on ? '#FFFFFF' : '#F2C94C'} />
                    </View>
                    <Text color={c.text} style={{ fontSize: 15, fontWeight: on ? '800' : '600' }}>{m.label}</Text>
                    {!m.ready && (
                      <View style={{ position: 'absolute', top: 6, right: 6, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: 'rgba(242,201,76,0.2)' }}>
                        <Text color="#F2C94C" style={{ fontSize: 10, fontWeight: '800' }}>Soon</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </Row>

            {/* Random PK */}
            <Row style={{ paddingVertical: 10, paddingLeft: 12, paddingRight: 10, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,184,166,0.25)' }}>
                <Ionicons name="shuffle" size={22} color="#2DD4BF" />
              </View>
              <Text color={c.text} style={{ flex: 1, fontSize: 17, fontWeight: '700' }}>Random PK</Text>
              <Pressable onPress={random} disabled={inviting !== null} accessibilityRole="button" accessibilityLabel="Start a random PK"
                style={{ paddingHorizontal: 22, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', opacity: inviting !== null ? 0.5 : 1 }}>
                <Text color="#0E131A" style={{ fontSize: 15, fontWeight: '800' }}>Start</Text>
              </Pressable>
            </Row>

            {/* Friends · Agency, search */}
            <Row style={{ marginTop: 4 }}>
              <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', gap: 26 }}>
                {([['friends', 'Friends'], ['agency', 'Agency']] as const).map(([id, label]) => {
                  const on = tab === id;
                  return (
                    <Pressable key={id} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={6} style={{ alignItems: 'center', gap: 5 }}>
                      <Text color={on ? c.text : c.textFaint} style={{ fontSize: 19, fontWeight: on ? '800' : '500' }}>{label}</Text>
                      <View style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: on ? c.text : 'transparent' }} />
                    </Pressable>
                  );
                })}
              </View>
              <Pressable onPress={() => { setSearching((s) => !s); setQuery(''); }} accessibilityRole="button" accessibilityLabel="Search" hitSlop={8}>
                <Ionicons name={searching ? 'close-circle-outline' : 'search'} size={24} color={c.text} />
              </Pressable>
            </Row>
            {searching && (
              <TextInput value={query} onChangeText={setQuery} autoFocus placeholder="Search name or title" placeholderTextColor={c.textFaint} autoCapitalize="none" autoCorrect={false}
                accessibilityLabel="Search live hosts"
                style={{ height: 42, borderRadius: 21, paddingHorizontal: 16, color: c.text, fontFamily: fonts.regular, fontSize: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' }} />
            )}

            <View>
              {top.map(row)}
              {top.length === 0 && (
                <Text color={c.textMuted} style={{ paddingVertical: 10 }}>
                  {loading || extra.loading ? 'Loading…' : tab === 'friends' ? 'No friends are live right now.' : extra.data?.agencyHosts ? 'No one from your agency is live right now.' : 'You are not in an agency.'}
                </Text>
              )}
            </View>

            <Text color={c.text} style={{ fontSize: 17, fontWeight: '800', marginTop: 4 }}>Suggestions</Text>
            <View>
              {suggestions.map(row)}
              {suggestions.length === 0 && !loading && <Text color={c.textMuted} style={{ paddingVertical: 10 }}>No other hosts are live right now.</Text>}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}
