import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { rpc } from '@/lib/api';
import { goalProgress } from '@/lib/liveControl';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';

import { compactNumber, Text } from './ui';

type Extras = { pinned_message: string | null; goal: { label: string; target: number; progress: number } | null } | null;

/** The host's live goal and pinned message for one room, refreshed every 10 s (viewers and host). */
export function useLiveExtras(roomId: string | undefined) {
  const supabase = useSupabase();
  const [data, setData] = useState<Extras>(null);
  useEffect(() => {
    if (!roomId) return;
    let live = true;
    const load = () => rpc<Extras>(supabase, 'room_live_extras', { p_room: roomId }).then((d) => { if (live) setData(d); }, () => {});
    const first = setTimeout(load, 0);
    const t = setInterval(load, 10_000);
    return () => { live = false; clearTimeout(first); clearInterval(t); };
  }, [supabase, roomId]);
  return data;
}

/** Gold progress bar of gifts toward the host's goal; says "Goal reached" once it is met. */
export function LiveGoalBar({ goal }: { goal: NonNullable<Extras>['goal'] }) {
  if (!goal) return null;
  const p = goalProgress(Number(goal.progress), Number(goal.target));
  return (
    <View accessibilityLabel={`Goal ${goal.label}: ${goal.progress} of ${goal.target} diamonds${p.done ? ', reached' : ''}`}
      style={{ marginHorizontal: 12, paddingHorizontal: 12, paddingVertical: 8, gap: 6, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.6)' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text variant="caption" color="#FDE68A" style={{ fontWeight: '800', flexShrink: 1 }} numberOfLines={1}>{p.done ? '🎉' : '🎯'} {goal.label}</Text>
        <Text variant="caption" color={c.text} style={{ fontWeight: '800', fontVariant: ['tabular-nums'] }}>{compactNumber(Number(goal.progress))} / {compactNumber(Number(goal.target))}</Text>
      </View>
      <View style={{ height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' }}>
        <LinearGradient colors={['#FDE68A', '#F59E0B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${Math.round(p.share * 100)}%`, height: '100%' }} />
      </View>
      {p.done && <Text variant="caption" color="#FDE68A" style={{ fontWeight: '800' }}>Goal reached! Thank you 💛</Text>}
    </View>
  );
}

/** The host's pinned message, at the top of the chat. */
export function PinnedMessage({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <LinearGradient colors={['rgba(139,92,246,0.85)', 'rgba(236,72,153,0.85)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      style={{ alignSelf: 'flex-start', maxWidth: '85%', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 }} accessibilityLabel={`Pinned by host: ${text}`}>
      <Text color="rgba(255,255,255,0.9)" style={{ fontSize: 11, fontWeight: '800' }}>📌 Pinned by host</Text>
      <Text color="#fff" style={{ fontWeight: '700' }}>{text}</Text>
    </LinearGradient>
  );
}
