import Ionicons from '@expo/vector-icons/Ionicons';
import { useRemoteParticipants } from '@livekit/components-react';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, TextInput, View } from 'react-native';

import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useAsync } from '@/lib/hooks';
import {
  CONTROL_TABS, edgeSwipe, GOAL_AMOUNTS, GOAL_LABEL_MAX, goalProgress, liveDuration, parseUserNumber, PIN_MAX, type ControlTab,
} from '@/lib/liveControl';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';
import { displayName } from '@/lib/types';

import { Avatar, Button, compactNumber, Row, Text } from './ui';

const PANEL_W = 312;
type Person = { user_id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number };
type Stats = { live: boolean; viewers: number; peak: number; new_fans: number; gifts: number; beans: number; started_at: string | null; top: (Person & { diamonds: number })[] };
type Extras = { pinned_message: string | null; goal: { label: string; target: number; progress: number } | null } | null;

/**
 * Host's Live control (Figma "Host features · C Control panel", picked 6 Nov 2026): swipe right from
 * the left edge (or tap the tab there) to slide it in; swipe left or tap outside to close. Five tabs:
 * Goal · Pin · Stats · Managers · Viewers. Lives inside <LiveStage> (Viewers reads the LiveKit room).
 */
export function LiveControlPanel({ roomId, top, bottom, onUserPress }: { roomId: string; top: number; bottom: number; onUserPress: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ControlTab>('stats');
  const [x] = useState(() => new Animated.Value(-PANEL_W - 20));
  const touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    Animated.timing(x, { toValue: open ? 0 : -PANEL_W - 20, duration: 220, useNativeDriver: true }).start();
  }, [open, x]);

  const onStart = (e: { nativeEvent: { pageX: number; pageY: number } }) => { touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }; };
  const onEnd = (want: 'open' | 'close') => (e: { nativeEvent: { pageX: number; pageY: number } }) => {
    const s = touch.current;
    touch.current = null;
    if (s && edgeSwipe(e.nativeEvent.pageX - s.x, e.nativeEvent.pageY - s.y) === want) setOpen(want === 'open');
  };

  return (
    <>
      {!open && (
        <>
          {/* Left-edge swipe zone and the gradient tab that opens the panel. */}
          <View onTouchStart={onStart} onTouchEnd={onEnd('open')} style={{ position: 'absolute', left: 0, top: top + 60, bottom: bottom + 80, width: 22 }} />
          <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Open Live control" hitSlop={8}
            style={{ position: 'absolute', left: 0, top: '42%' }}>
            <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
              style={{ width: 22, height: 72, borderTopRightRadius: 12, borderBottomRightRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="chevron-forward" size={16} color="#fff" />
            </LinearGradient>
          </Pressable>
        </>
      )}
      {open && <Pressable onPress={() => setOpen(false)} accessibilityLabel="Close Live control" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)' }} />}
      <Animated.View onTouchStart={onStart} onTouchEnd={onEnd('close')} pointerEvents={open ? 'auto' : 'none'}
        style={{ position: 'absolute', left: 0, top: top + 50, bottom: bottom + 20, width: PANEL_W, transform: [{ translateX: x }],
          backgroundColor: 'rgba(14,19,48,0.97)', borderTopRightRadius: 28, borderBottomRightRadius: 28, borderWidth: 1, borderColor: c.glassEdge, padding: 14, gap: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="h3" color={c.text}>Live control</Text>
          <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
            <Ionicons name="chevron-back" size={22} color={c.textMuted} />
          </Pressable>
        </Row>
        <Row gap={5}>
          {CONTROL_TABS.map((t) => {
            const on = tab === t.id;
            const inner = (
              <View style={{ alignItems: 'center', gap: 3, paddingVertical: 8 }}>
                <Ionicons name={t.icon as 'flag-outline'} size={17} color="#fff" />
                <Text color="#fff" style={{ fontSize: 9, fontWeight: '800', opacity: on ? 1 : 0.7 }}>{t.label}</Text>
              </View>
            );
            return (
              <Pressable key={t.id} onPress={() => setTab(t.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flex: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: on ? undefined : 'rgba(255,255,255,0.06)' }}>
                {on ? <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>{inner}</LinearGradient> : inner}
              </Pressable>
            );
          })}
        </Row>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
          {open && tab === 'goal' && <GoalTab roomId={roomId} />}
          {open && tab === 'pin' && <PinTab roomId={roomId} />}
          {open && tab === 'stats' && <StatsTab onUserPress={(id) => { setOpen(false); onUserPress(id); }} />}
          {open && tab === 'managers' && <ManagersTab onUserPress={(id) => { setOpen(false); onUserPress(id); }} />}
          {open && tab === 'viewers' && <ViewersTab onUserPress={(id) => { setOpen(false); onUserPress(id); }} />}
        </ScrollView>
      </Animated.View>
    </>
  );
}

function useExtras(roomId: string) {
  const supabase = useSupabase();
  return useAsync(() => rpc<Extras>(supabase, 'room_live_extras', { p_room: roomId }), [roomId]);
}

const field = { color: c.text, backgroundColor: 'rgba(5,7,13,0.6)', borderRadius: 14, borderWidth: 1, borderColor: c.glassEdge, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 } as const;
const hint = (s: string) => <Text variant="caption" color={c.textMuted}>{s}</Text>;

function GoalTab({ roomId }: { roomId: string }) {
  const supabase = useSupabase();
  const extras = useExtras(roomId);
  const goal = extras.data?.goal ?? null;
  const [label, setLabel] = useState('');
  const [target, setTarget] = useState<number>(GOAL_AMOUNTS[1]);
  const [busy, setBusy] = useState(false);
  const save = async (clear: boolean) => {
    if (!clear && !label.trim()) return Alert.alert('Add a name', 'Say what the goal is for, e.g. "New mic".');
    setBusy(true);
    try {
      await rpc(supabase, 'set_room_goal', clear ? { p_label: null, p_target: null } : { p_label: label.trim(), p_target: target });
      setLabel('');
      extras.reload();
    } catch (e) {
      Alert.alert("Couldn't save the goal", friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  const p = goal ? goalProgress(Number(goal.progress), Number(goal.target)) : null;
  return (
    <View style={{ gap: 10 }}>
      {goal && p && (
        <View style={{ gap: 6, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.5)' }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" color="#FDE68A" style={{ fontWeight: '800' }}>🎯 {goal.label}</Text>
            <Text variant="caption" color={c.text} style={{ fontWeight: '800' }}>{compactNumber(Number(goal.progress))} / {compactNumber(Number(goal.target))}</Text>
          </Row>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' }}>
            <LinearGradient colors={['#FDE68A', '#F59E0B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${Math.round(p.share * 100)}%`, height: '100%' }} />
          </View>
          {p.done && <Text variant="caption" color="#FDE68A">🎉 Goal reached!</Text>}
        </View>
      )}
      {hint('Viewers see a gold bar of gifts toward your goal during this live.')}
      <TextInput value={label} onChangeText={setLabel} maxLength={GOAL_LABEL_MAX} placeholder="What is it for? e.g. New mic" placeholderTextColor={c.textMuted} style={field} />
      <Row gap={6} style={{ flexWrap: 'wrap' }}>
        {GOAL_AMOUNTS.map((a) => (
          <Pressable key={a} onPress={() => setTarget(a)} accessibilityRole="radio" accessibilityState={{ selected: target === a }}
            style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: target === a ? c.primary : 'rgba(255,255,255,0.08)' }}>
            <Text variant="caption" color={target === a ? c.primaryText : c.text} style={{ fontWeight: '800' }}>◆ {compactNumber(a)}</Text>
          </Pressable>
        ))}
      </Row>
      <Button title={goal ? 'Start a new goal' : 'Start goal'} loading={busy} onPress={() => void save(false)} />
      {goal && <Button title="Clear goal" variant="ghost" onPress={() => void save(true)} disabled={busy} />}
      {hint('Counts gifts from the moment you start it.')}
    </View>
  );
}

function PinTab({ roomId }: { roomId: string }) {
  const supabase = useSupabase();
  const extras = useExtras(roomId);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = extras.data?.pinned_message ?? null;
  const value = text ?? current ?? '';
  const save = async (clear: boolean) => {
    setBusy(true);
    try {
      await rpc(supabase, 'set_room_pin', { p_text: clear ? null : value });
      setText(null);
      extras.reload();
    } catch (e) {
      Alert.alert("Couldn't pin", friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 10 }}>
      {hint('One message stays at the top of chat for everyone until you unpin it.')}
      <TextInput value={value} onChangeText={setText} maxLength={PIN_MAX} multiline placeholder="e.g. Live every night 9 pm · be kind 💜" placeholderTextColor={c.textMuted} style={[field, { minHeight: 70 }]} />
      <Text variant="caption" color={c.textMuted} style={{ textAlign: 'right' }}>{value.length}/{PIN_MAX}</Text>
      <Row gap={8}>
        <View style={{ flex: 1 }}><Button title="Pin" loading={busy} disabled={!value.trim()} onPress={() => void save(false)} /></View>
        <View style={{ flex: 1 }}><Button title="Unpin" variant="secondary" disabled={busy || !current} onPress={() => void save(true)} /></View>
      </Row>
    </View>
  );
}

function StatsTab({ onUserPress }: { onUserPress: (id: string) => void }) {
  const supabase = useSupabase();
  const stats = useAsync(() => rpc<Stats>(supabase, 'host_live_stats'), []);
  const [now, setNow] = useState(() => Date.now());
  // Refresh every 5 s while the tab is open.
  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); stats.reload(); }, 5000);
    return () => clearInterval(t);
  }, [stats.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = stats.data;
  if (!s) return stats.error ? <Text color={c.textMuted}>{friendlyError(stats.error)}</Text> : <ActivityIndicator color={c.primary} />;
  const cells: [string, string, string][] = [
    [s.viewers.toLocaleString(), 'Viewers now', c.text], [s.peak.toLocaleString(), 'Peak viewers', '#7DD3FC'],
    [`+${s.new_fans}`, 'New fans', '#5EEAD4'], [s.gifts.toLocaleString(), 'Gifts', '#F9A8D4'],
    [compactNumber(Number(s.beans)), 'Beans earned', '#FDE68A'], [liveDuration(s.started_at, now), 'Live time', '#FDA4AF'],
  ];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {cells.map(([v, l, col]) => (
          <View key={l} style={{ width: '48%', padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', gap: 2 }}>
            <Text color={col} style={{ fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{v}</Text>
            <Text variant="caption" color={c.textMuted}>{l}</Text>
          </View>
        ))}
      </View>
      <Text variant="label" color={c.text}>Top gifters this live</Text>
      {s.top.length === 0 ? hint('No gifts yet.') : s.top.slice(0, 3).map((g, i) => <PersonRow key={g.user_id} p={g} rank={i + 1} right={`◆ ${Number(g.diamonds).toLocaleString()}`} onPress={() => onUserPress(g.user_id)} />)}
    </View>
  );
}

function ManagersTab({ onUserPress }: { onUserPress: (id: string) => void }) {
  const supabase = useSupabase();
  const list = useAsync(() => rpc<Person[]>(supabase, 'my_room_admins'), []);
  const [id, setId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const change = async (key: string, args: { p_user_number: number; p_enabled: boolean }) => {
    setBusy(key);
    try {
      await rpc(supabase, 'set_room_admin_by_number', args);
      setId('');
      list.reload();
    } catch (e) {
      Alert.alert("Couldn't update managers", friendlyError(e));
    } finally {
      setBusy(null);
    }
  };
  const add = () => {
    const n = parseUserNumber(id);
    if (!n) return Alert.alert('Check the ID', 'Enter their 8-digit Zynalive ID.');
    void change('add', { p_user_number: n, p_enabled: true });
  };
  return (
    <View style={{ gap: 10 }}>
      {hint('Managers can mute and remove people in your chat. Up to 5, and they must follow you.')}
      {list.data?.length === 0 && hint('No managers yet.')}
      {list.data?.map((m) => (
        <PersonRow key={m.user_id} p={m} onPress={() => onUserPress(m.user_id)}
          action={<Button title="Remove" size="sm" variant="softDanger" loading={busy === m.user_id} onPress={() => void change(m.user_id, { p_user_number: m.user_number, p_enabled: false })} />} />
      ))}
      <Text variant="caption" color={c.textMuted}>Add a manager</Text>
      <Row gap={8}>
        <TextInput value={id} onChangeText={setId} keyboardType="number-pad" placeholder="8-digit ID" placeholderTextColor={c.textMuted} style={[field, { flex: 1 }]} />
        <Button title="Add" loading={busy === 'add'} onPress={add} />
      </Row>
      {hint('Or tap someone in chat → Make admin.')}
    </View>
  );
}

function ViewersTab({ onUserPress }: { onUserPress: (id: string) => void }) {
  const supabase = useSupabase();
  const [mode, setMode] = useState<'watching' | 'contributions'>('watching');
  const participants = useRemoteParticipants();
  const ids = participants.map((p) => p.identity).filter(Boolean).sort();
  const watching = useAsync(async () => {
    if (ids.length === 0) return [] as Person[];
    const r = await supabase.from('profiles').select('id,display_name,username,avatar_url,user_number').in('id', ids.slice(0, 200));
    return ((r.data ?? []) as (Omit<Person, 'user_id'> & { id: string })[]).map((p) => ({ ...p, user_id: p.id }));
  }, [ids.join(',')]);
  const stats = useAsync(() => rpc<Stats>(supabase, 'host_live_stats'), [mode]);
  const tabs: ['watching' | 'contributions', string][] = [['watching', `Watching · ${ids.length}`], ['contributions', 'Contributions']];
  return (
    <View style={{ gap: 10 }}>
      <Row gap={4} style={{ padding: 3, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.3)' }}>
        {tabs.map(([k, l]) => (
          <Pressable key={k} onPress={() => setMode(k)} accessibilityRole="tab" accessibilityState={{ selected: mode === k }}
            style={{ flex: 1, paddingVertical: 7, borderRadius: 15, alignItems: 'center', backgroundColor: mode === k ? c.primary : 'transparent' }}>
            <Text variant="caption" color={mode === k ? c.primaryText : c.text} style={{ fontWeight: '800' }}>{l}</Text>
          </Pressable>
        ))}
      </Row>
      {mode === 'watching'
        ? (watching.data?.length ? watching.data.map((p) => <PersonRow key={p.user_id} p={p} onPress={() => onUserPress(p.user_id)} />) : hint(watching.loading ? 'Loading…' : 'No one else is watching right now.'))
        : (stats.data?.top.length ? stats.data.top.map((g, i) => <PersonRow key={g.user_id} p={g} rank={i + 1} right={`◆ ${Number(g.diamonds).toLocaleString()}`} onPress={() => onUserPress(g.user_id)} />) : hint('No gifts yet this live.'))}
      {hint('Tap a person for their card: Follow · Make admin · Mute · Remove.')}
    </View>
  );
}

function PersonRow({ p, rank, right, action, onPress }: { p: Person; rank?: number; right?: string; action?: React.ReactNode; onPress: () => void }) {
  const name = displayName(p) || `ID ${p.user_number}`;
  return (
    <Row gap={10}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Avatar uri={p.avatar_url} name={name} size={38} ring={rank ? ['#FBBF24', '#CBD5E1', '#D97706'][rank - 1] : undefined} />
        <View style={{ flex: 1 }}>
          <Text color={c.text} style={{ fontWeight: '700' }} numberOfLines={1}>{rank ? `${rank}. ` : ''}{name}</Text>
          <Text variant="caption" color={c.textMuted}>ID {p.user_number}</Text>
        </View>
        {right && <Text variant="caption" color="#FDE68A" style={{ fontWeight: '800' }}>{right}</Text>}
      </Pressable>
      {action}
    </Row>
  );
}
