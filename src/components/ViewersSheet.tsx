import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { Avatar, Sheet, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';
import { displayName } from '@/lib/types';

type Person = { user_id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number | null; diamonds?: number };

/**
 * Host live → tap the 👁 viewer count (Figma "Host live · viewers list", picked A · Bottom sheet list, 7 Nov):
 * two tabs, Watching now (who is in the LiveKit room right now) and Top gifters (this live, from
 * host_live_stats). Tap anyone to open their profile card (follow, mute, kick, make admin).
 */
export function ViewersSheet({ visible, ids, onClose, onUserPress }: { visible: boolean; ids: string[]; onClose: () => void; onUserPress: (id: string) => void }) {
  const supabase = useSupabase();
  const [tab, setTab] = useState<'watching' | 'gifters'>('watching');
  const key = ids.join(',');
  const watching = useAsync(async () => {
    if (!visible || ids.length === 0) return [] as Person[];
    const r = await supabase.from('profiles').select('id,display_name,username,avatar_url,user_number').in('id', ids.slice(0, 200));
    if (r.error) throw r.error;
    const rows = (r.data ?? []) as (Omit<Person, 'user_id'> & { id: string })[];
    return rows.map((p) => ({ ...p, user_id: p.id }));
  }, [visible, key]);
  const gifters = useAsync(async () => (visible ? (await rpc<{ top: Person[] }>(supabase, 'host_live_stats')).top ?? [] : null), [visible, tab]);
  // Gifts this live, to show next to people in Watching now.
  const sent = new Map((gifters.data ?? []).map((g) => [g.user_id, Number(g.diamonds ?? 0)]));

  const list = tab === 'watching' ? watching : gifters;
  const people: Person[] = tab === 'watching'
    ? (watching.data ?? []).map((p) => ({ ...p, diamonds: sent.get(p.user_id) }))
    : (gifters.data ?? []);
  const empty = tab === 'watching' ? 'No one else is watching right now.' : 'No gifts yet this live.';

  return (
    <Sheet visible={visible} onClose={onClose} title="Viewers" tone="live">
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 6, padding: 4, borderRadius: 22, borderWidth: 1, borderColor: c.border }}>
        {([['watching', `Watching now · ${ids.length}`], ['gifters', 'Top gifters']] as const).map(([k, l]) => (
          <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}
            style={{ flex: 1, paddingVertical: 9, borderRadius: 18, alignItems: 'center', backgroundColor: tab === k ? c.primary : 'transparent' }}>
            <Text variant="caption" color={tab === k ? c.primaryText : c.textMuted} style={{ fontWeight: '800', fontSize: 13 }}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 4 }}>
        {list.loading && !people.length ? (
          <ActivityIndicator color={c.primary} style={{ paddingVertical: 24 }} />
        ) : list.error ? (
          <Pressable onPress={list.reload} accessibilityRole="button" style={{ paddingVertical: 24, alignItems: 'center' }}>
            <Text color={c.textMuted}>Couldn’t load. Tap to try again.</Text>
          </Pressable>
        ) : people.length === 0 ? (
          <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 24 }}>{empty}</Text>
        ) : people.map((p, i) => {
          const name = displayName(p) || `ID ${p.user_number}`;
          const rank = tab === 'gifters' ? i + 1 : 0;
          return (
            <Pressable key={p.user_id} onPress={() => onUserPress(p.user_id)} accessibilityRole="button"
              accessibilityLabel={`${name}${p.diamonds ? `, sent ${p.diamonds} diamonds` : ''}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, opacity: pressed ? 0.7 : 1 })}>
              <Avatar uri={p.avatar_url} name={name} size={40} ring={rank > 0 && rank <= 3 ? ['#FBBF24', '#CBD5E1', '#D97706'][rank - 1] : undefined} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text color={c.text} style={{ fontWeight: '700' }} numberOfLines={1}>{rank ? `${rank}. ` : ''}{name}</Text>
                {p.user_number != null && <Text variant="caption" color={c.textFaint}>ID {p.user_number}</Text>}
              </View>
              {!!p.diamonds && <Text variant="caption" color="#FDE68A" style={{ fontWeight: '800' }}>◆ {p.diamonds.toLocaleString()}</Text>}
              <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
            </Pressable>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}
