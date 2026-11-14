import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LevelBadge, useLevelsOf } from '@/components/LevelBadge';
import { Avatar, Button, compactNumber, Row, Text, type IconName } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { countryName } from '@/lib/country';
import { friendlyError } from '@/lib/errors';
import { useAsync } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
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
  // Main list, PK records (clock) or PK Setting (gear) — owner, 14 Nov.
  const [view, setView] = useState<'main' | 'records' | 'settings'>('main');
  const history = view === 'records';
  const { profile } = useProfile();
  const [saving, setSaving] = useState(false);
  const [settingsEdit, setSettingsEdit] = useState<PkSettings | null>(null);
  const [recordsTab, setRecordsTab] = useState<'1v1' | 'team'>('1v1');
  const [settingsTab, setSettingsTab] = useState<'1v1' | 'multi' | 'team'>('1v1');

  const extra = useAsync(async () => {
    if (!visible) return null;
    const [mine, theirs, myHost, setting, prefs] = await Promise.all([
      supabase.from('follows').select('followee_id').eq('follower_id', userId!),
      supabase.from('follows').select('follower_id').eq('followee_id', userId!),
      supabase.from('hosts').select('agency_id').eq('user_id', userId!).maybeSingle(),
      supabase.from('platform_settings').select('value').eq('key', 'pk_battle').maybeSingle(),
      // PK Setting rows: mine, and hosts who asked not to be recommended (empty if the table isn't there yet).
      supabase.from('pk_settings').select('user_id,duration_seconds,random_region,recommend,auto_open').or(`user_id.eq.${userId},recommend.eq.false`),
    ]);
    const prefRows = (prefs.error ? [] : prefs.data ?? []) as (PkSettings & { user_id: string })[];
    const own = prefRows.find((r) => r.user_id === userId) ?? null;
    const hidden = new Set(prefRows.filter((r) => !r.recommend && r.user_id !== userId).map((r) => r.user_id));
    const followsMe = new Set((theirs.data ?? []).map((f) => f.follower_id));
    // Friends: you follow each other.
    const friends = new Set((mine.data ?? []).map((f) => f.followee_id).filter((id) => followsMe.has(id)));
    const agencyId = (myHost.data as { agency_id?: string | null } | null)?.agency_id ?? null;
    const agencyHosts = agencyId
      ? new Set(((await supabase.from('hosts').select('user_id').eq('agency_id', agencyId)).data ?? []).map((h) => h.user_id))
      : null;
    const seconds = Number((setting.data?.value as { duration_seconds?: number } | null)?.duration_seconds) || 180;
    const settings: PkSettings = own ?? { duration_seconds: seconds, random_region: 'any', recommend: true, auto_open: false };
    return { friends, agencyHosts, hidden, settings, settingsReady: !prefs.error, minutes: Math.max(1, Math.round(settings.duration_seconds / 60)) };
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

  const levels = useLevelsOf([...rooms.map((r) => r.host_id), ...(profile ? [profile.id] : []), ...(past.data ?? []).map((b) => b.opponent?.id ?? '').filter(Boolean)]);
  const q = query.trim().toLowerCase();
  const matches = (r: Room) => !q || [displayName(r.host), r.title, r.host?.username ?? ''].some((s) => s.toLowerCase().includes(q));
  const group = tab === 'friends' ? extra.data?.friends : extra.data?.agencyHosts;
  const hidden = extra.data?.hidden ?? new Set<string>();
  const settings = settingsEdit ?? extra.data?.settings ?? { duration_seconds: 180, random_region: 'any', recommend: true, auto_open: false };
  const top = rooms.filter((r) => group?.has(r.host_id) && matches(r));
  // Hosts who turned off "Allow to be recommended" stay out of suggestions and Random PK (friends still see them).
  const suggestions = rooms.filter((r) => !group?.has(r.host_id) && !hidden.has(r.host_id) && matches(r));

  const random = () => {
    const sameCountry = settings.random_region === 'country' && profile?.country;
    const pool = rooms.filter((r) => !hidden.has(r.host_id) && (!sameCountry || r.host?.country === profile?.country));
    if (!pool.length) return Alert.alert('No one to match', sameCountry ? `No other host from ${countryName(profile!.country!)} is live right now. Try again soon, or set Random PK region to Any.` : 'No other hosts are live right now. Try again in a minute.');
    onInvite(pool[Math.floor(Math.random() * pool.length)].id);
  };

  const saveSettings = async (next: PkSettings) => {
    setSettingsEdit(next);
    setSaving(true);
    try {
      await rpc(supabase, 'set_pk_settings', { p_duration_seconds: next.duration_seconds, p_random_region: next.random_region, p_recommend: next.recommend, p_auto_open: next.auto_open });
    } catch (e) {
      setSettingsEdit(null);
      Alert.alert('Could not save', friendlyError(e));
    } finally {
      setSaving(false);
    }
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
        {/* Header: records (clock) · settings (gear) · PK ? · close; sub-pages get a back arrow. */}
        <Row style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 }}>
          {view === 'main' ? (
            <Row gap={16} style={{ width: 76 }}>
              <Pressable onPress={() => setView('records')} accessibilityRole="button" accessibilityLabel="PK records" hitSlop={8}>
                <Ionicons name="time-outline" size={26} color={c.text} />
              </Pressable>
              <Pressable onPress={() => setView('settings')} accessibilityRole="button" accessibilityLabel="PK setting" hitSlop={8}>
                <Ionicons name="settings-outline" size={25} color={c.text} />
              </Pressable>
            </Row>
          ) : (
            <Pressable onPress={() => setView('main')} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={{ width: 76 }}>
              <Ionicons name="chevron-back" size={28} color={c.text} />
            </Pressable>
          )}
          <Row gap={6} style={{ flex: 1, justifyContent: 'center' }}>
            <Text color={c.text} style={view === 'main' ? { fontSize: 24, lineHeight: 30, fontWeight: '900', fontStyle: 'italic' } : { fontSize: 19, lineHeight: 26, fontWeight: '800' }}>
              {view === 'main' ? 'PK' : view === 'records' ? 'PK records' : 'PK Setting'}
            </Text>
            {view === 'main' && (
              <Pressable onPress={rules} accessibilityRole="button" accessibilityLabel="How PK works" hitSlop={8}>
                <Ionicons name="help-circle-outline" size={20} color={c.textMuted} />
              </Pressable>
            )}
          </Row>
          <View style={{ width: 76, alignItems: 'flex-end' }}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
              <Ionicons name="close" size={28} color={c.text} />
            </Pressable>
          </View>
        </Row>

        {view === 'settings' ? (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 28 }}>
            {/* 1v1 PK · Multi PK · Team PK (owner, 14 Nov). Only 1v1 battles exist today. */}
            <View style={{ flexDirection: 'row', gap: 26, marginBottom: 6 }}>
              {([['1v1', '1v1 PK'], ['multi', 'Multi PK'], ['team', 'Team PK']] as const).map(([id, label]) => {
                const on = settingsTab === id;
                return (
                  <Pressable key={id} onPress={() => setSettingsTab(id)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={6} style={{ alignItems: 'center', gap: 5 }}>
                    <Text color={on ? c.text : c.textFaint} style={{ fontSize: 18, fontWeight: on ? '800' : '500' }}>{label}</Text>
                    <View style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: on ? c.text : 'transparent' }} />
                  </Pressable>
                );
              })}
            </View>
            {settingsTab !== '1v1' ? (
              <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 40 }}>
                {settingsTab === 'multi' ? 'Multi PK' : 'Team PK'} is coming soon. Its settings will appear here.
              </Text>
            ) : (
              <>
                <SettingRow label="PK mode" help={() => Alert.alert('PK mode', 'Single Round PK: one round, the higher score wins. Best of three PK: up to three rounds, the first to win two rounds wins (coming soon).')}>
                  <Row gap={6}>
                    <Choice label="Single Round PK" on onPress={() => undefined} />
                    <Choice label="Best of three PK" on={false} soon onPress={() => soon('Best of three PK')} />
                  </Row>
                </SettingRow>
                <SettingRow label="Time" value={`${settings.duration_seconds / 60} mins`} disabled={saving || !extra.data?.settingsReady}
                  onPress={() => Alert.alert('Time', 'How long battles you start last.', [
                    // Android shows at most three buttons, so no Cancel here: tapping outside closes it.
                    ...[180, 300, 600].map((sec) => ({ text: `${sec / 60} mins`, onPress: () => void saveSettings({ ...settings, duration_seconds: sec }) })),
                  ], { cancelable: true })} />
                <SettingRow label="Enable prediction mode: win or lose" soon>
                  <Switch value={false} disabled trackColor={{ false: 'rgba(255,255,255,0.2)', true: '#2DD4BF' }} thumbColor="#FFFFFF" accessibilityLabel="Prediction mode, coming soon" />
                </SettingRow>
                <SettingRow label="Will PK be opened directly after the connection" hint="On: when a host invites you, the battle starts at once">
                  <Switch value={settings.auto_open} disabled={saving || !extra.data?.settingsReady} onValueChange={(v) => void saveSettings({ ...settings, auto_open: v })}
                    trackColor={{ false: 'rgba(255,255,255,0.2)', true: '#2DD4BF' }} thumbColor="#FFFFFF" accessibilityLabel="Open PK directly after the connection" />
                </SettingRow>
                <SettingRow label="Random PK gender preference" value="Both" soon onPress={() => soon('Gender preference')} />
                <SettingRow label="Random PK region preference" value={settings.random_region === 'country' && profile?.country ? countryName(profile.country) : 'Any'}
                  disabled={saving || !extra.data?.settingsReady}
                  onPress={() => Alert.alert('Random PK region preference', 'Who Random PK can match you with.', [
                    { text: 'Any', onPress: () => void saveSettings({ ...settings, random_region: 'any' }) },
                    ...(profile?.country ? [{ text: countryName(profile.country), onPress: () => void saveSettings({ ...settings, random_region: 'country' as const }) }] : []),
                    { text: 'Cancel', style: 'cancel' as const },
                  ], { cancelable: true })} />
                <SettingRow label="Auto Match" soon help={() => Alert.alert('Auto Match', 'When on, you are matched with another live host automatically while you are live (coming soon).')}>
                  <Switch value={false} disabled trackColor={{ false: 'rgba(255,255,255,0.2)', true: '#2DD4BF' }} thumbColor="#FFFFFF" accessibilityLabel="Auto Match, coming soon" />
                </SettingRow>
                <SettingRow label="Allow to be recommended to other hosts">
                  <Switch value={settings.recommend} disabled={saving || !extra.data?.settingsReady} onValueChange={(v) => void saveSettings({ ...settings, recommend: v })}
                    trackColor={{ false: 'rgba(255,255,255,0.2)', true: '#2DD4BF' }} thumbColor="#FFFFFF" accessibilityLabel="Allow to be recommended to other hosts" />
                </SettingRow>
                <View style={{ marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', gap: 4 }}>
                  <Text variant="caption" color={c.textMuted}>1. A battle lasts the time set by the host who sends the invite.</Text>
                  <Text variant="caption" color={c.textMuted}>2. Gifts sent to each side add to its score; the higher score wins.</Text>
                  <Text variant="caption" color={c.textMuted}>3. When you are not recommended, friends can still invite you.</Text>
                  {extra.data && !extra.data.settingsReady && <Text variant="caption" color="#F2C94C">PK settings are being set up; you can change them shortly.</Text>}
                </View>
              </>
            )}
          </ScrollView>
        ) : history ? (
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', gap: 26, paddingHorizontal: 18, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
              {([['1v1', '1v1 PK'], ['team', 'Team PK']] as const).map(([id, label]) => {
                const on = recordsTab === id;
                return (
                  <Pressable key={id} onPress={() => setRecordsTab(id)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={6} style={{ alignItems: 'center', gap: 5 }}>
                    <Text color={on ? c.text : c.textFaint} style={{ fontSize: 18, fontWeight: on ? '800' : '500' }}>{label}</Text>
                    <View style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: on ? c.text : 'transparent' }} />
                  </Pressable>
                );
              })}
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
              {recordsTab === 'team' ? (
                <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 32 }}>No Team PK battles yet.</Text>
              ) : (past.data ?? []).length === 0 ? (
                <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 32 }}>{past.loading ? 'Loading…' : 'No PK battles yet.'}</Text>
              ) : (past.data ?? []).map((b) => {
                const mineA = b.room_a_id === myRoomId;
                const my = mineA ? b.score_a : b.score_b;
                const their = mineA ? b.score_b : b.score_a;
                const result = !b.winner_room_id ? 'DRAW' : b.winner_room_id === myRoomId ? 'WIN' : 'LOSE';
                const col = result === 'WIN' ? '#2DD4BF' : result === 'LOSE' ? '#FF5A61' : c.textMuted;
                return (
                  <View key={b.id} style={{ paddingVertical: 16, gap: 10, borderBottomWidth: 6, borderBottomColor: 'rgba(255,255,255,0.04)' }}>
                    <Text variant="caption" color={c.textFaint} style={{ textAlign: 'center' }}>{b.ended_at ? new Date(b.ended_at).toLocaleString() : ''}</Text>
                    <Text style={{ textAlign: 'center', fontSize: 22, lineHeight: 28, fontWeight: '900' }} color={col}>{result}</Text>
                    <Row gap={10}>
                      <RecordSide person={profile ? { id: profile.id, display_name: profile.display_name, username: profile.username, avatar_url: profile.avatar_url } : null} level={levels.get(profile?.id ?? '')?.host} score={my} />
                      <RecordSide person={b.opponent ?? null} level={levels.get(b.opponent?.id ?? '')?.host} score={their} />
                    </Row>
                  </View>
                );
              })}
            </ScrollView>
          </View>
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

type PkSettings = { duration_seconds: number; random_region: 'any' | 'country'; recommend: boolean; auto_open: boolean };

/** One PK Setting line: label (with ?, hint or Soon) on the left; a control, or a value with › that opens a choice, on the right. */
function SettingRow({ label, hint, help, soon, value, onPress, disabled, children }: {
  label: string; hint?: string; help?: () => void; soon?: boolean; value?: string; onPress?: () => void; disabled?: boolean; children?: ReactNode;
}) {
  const body = (
    <Row style={{ paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)', opacity: soon ? 0.6 : 1 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Row gap={6}>
          <Text color={c.text} style={{ fontSize: 16, fontWeight: '600', flexShrink: 1 }}>{label}</Text>
          {help && (
            <Pressable onPress={help} accessibilityRole="button" accessibilityLabel={`About ${label}`} hitSlop={8}>
              <Ionicons name="help-circle-outline" size={18} color={c.textMuted} />
            </Pressable>
          )}
          {soon && (
            <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: 'rgba(242,201,76,0.2)' }}>
              <Text color="#F2C94C" style={{ fontSize: 10, fontWeight: '800' }}>Soon</Text>
            </View>
          )}
        </Row>
        {hint && <Text variant="caption" color={c.textFaint}>{hint}</Text>}
      </View>
      {value !== undefined && (
        <Row gap={4}>
          <Text color={c.textMuted} style={{ fontSize: 15 }}>{value}</Text>
          <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
        </Row>
      )}
      {children}
    </Row>
  );
  return onPress
    ? <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={value ? `${label}: ${value}` : label}>{body}</Pressable>
    : body;
}

/** Small selectable pill (PK mode). */
function Choice({ label, on, soon, disabled, onPress }: { label: string; on: boolean; soon?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !!disabled }}
      style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? '#2DD4BF' : 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: on ? '#2DD4BF' : 'rgba(255,255,255,0.18)', opacity: soon ? 0.6 : 1 }}>
      <Text color={on ? '#06221E' : c.text} style={{ fontSize: 13, fontWeight: on ? '800' : '500' }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** One side of a PK record: photo, name, host level and the score (diamonds received in the battle). */
function RecordSide({ person, level, score }: { person: { id?: string; display_name?: string | null; username?: string | null; avatar_url?: string | null } | null; level?: number; score: number }) {
  return (
    <View style={{ flex: 1, padding: 12, gap: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }}>
      <Row gap={8}>
        <Avatar uri={person?.avatar_url} name={displayName(person)} size={40} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text variant="label" color={c.text} numberOfLines={1}>{displayName(person)}</Text>
          {!!level && level > 0 && <LevelBadge kind="host" level={level} />}
        </View>
      </Row>
      <Row gap={6}>
        <Ionicons name="diamond" size={15} color="#7CC4FF" />
        <Text variant="label" color={c.text}>{compactNumber(score)}</Text>
      </Row>
    </View>
  );
}
