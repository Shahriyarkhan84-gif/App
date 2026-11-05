import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Avatar, compactNumber, Row, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { svipProgress } from '@/lib/svip';
import { useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';
import { groupByDay, toVisitorsPage, visitTime, type Visitor } from '@/lib/visitors';

/**
 * Visitors list, used by the Visitors page and the sheet on your own profile. Me → Visitors: total visitors and visitors today on top, then the last 30 visitors under day
 * headings, each with their VIP level, the time of the visit and a Follow (+) button. Only you see it.
 */
/** The visitors list (totals, last 30 by day). `compact`: inside a sheet (no outer padding/width). */
export function VisitorsList({ compact, onOpenPerson }: { compact?: boolean; onOpenPerson?: () => void }) {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const offline = useOffline();
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const page = toVisitorsPage(await rpc<unknown>(supabase, 'my_profile_visitors', { p_limit: 30 }));
    const ids = page.visitors.map((v) => v.viewer_id);
    const following = ids.length
      ? await supabase.from('follows').select('followee_id').eq('follower_id', userId!).in('followee_id', ids)
      : { data: [] as { followee_id: string }[], error: null };
    if (following.error) throw following.error;
    setChanged({});
    return { ...page, following: new Set((following.data ?? []).map((f) => f.followee_id as string)) };
  }, [userId], 'visitors');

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

  const groups = data ? groupByDay(data.visitors) : [];

  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={compact ? { paddingBottom: 16, gap: 16 } : { padding: 16, paddingBottom: 32, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            {/* Figma "Visitors · button + page": totals on a glass card, today in teal. */}
            <Row gap={0} style={{ paddingVertical: 18, borderRadius: 22, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
              {([['Total visitors', data.total, c.text], ['Visitors today', data.today, c.primary]] as const).map(([label, n, color], i) => (
                <View key={label} style={{ flex: 1, alignItems: 'center', gap: 4, borderLeftWidth: i ? 1 : 0, borderLeftColor: c.divider }}>
                  <Text variant="display" color={color}>{compactNumber(Number(n))}</Text>
                  <Text variant="caption" muted>{label}</Text>
                </View>
              ))}
            </Row>

            <View style={{ gap: 4 }}>
              <Text variant="h2">Last 30 visitors</Text>
              <Row gap={4}>
                <Ionicons name="lock-closed" size={12} color={c.textMuted} />
                <Text variant="caption" muted>Only you can see who visited</Text>
              </Row>
            </View>

            {groups.length === 0 && (
              <View style={{ alignItems: 'center', gap: 8, paddingVertical: 32 }}>
                <Ionicons name="eye-outline" size={32} color={c.textFaint} />
                <Text style={{ fontWeight: '600' }}>No visitors yet</Text>
                <Text variant="caption" muted style={{ textAlign: 'center' }}>When someone opens your profile, they show up here.</Text>
              </View>
            )}

            {groups.map((g) => (
              <View key={g.day} style={{ gap: 4 }}>
                <Text muted style={{ fontWeight: '600' }}>{g.day}</Text>
                {g.visitors.map((v) => (
                  <VisitorRow key={v.viewer_id} v={v} onOpen={onOpenPerson} following={isFollowing(v.viewer_id)} busy={busy === v.viewer_id} onFollow={() => void toggle(v.viewer_id)} />
                ))}
              </View>
            ))}
          </ScrollView>
        )}
    </StateView>
  );
}

function VisitorRow({ v, following, busy, onFollow, onOpen }: { v: Visitor; following: boolean; busy: boolean; onFollow: () => void; onOpen?: () => void }) {
  const { c } = useTheme();
  const vip = svipProgress(Number(v.diamonds_bought)).current;
  const name = displayName(v) || `ID ${v.user_number}`;
  return (
    <Row gap={12} style={{ paddingVertical: 10 }}>
      <Pressable onPress={() => { onOpen?.(); router.push({ pathname: '/user/[id]', params: { id: v.viewer_id } }); }} accessibilityRole="button"
        accessibilityLabel={`${name}, visited at ${visitTime(v.last_at)}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar uri={v.avatar_url} name={name} size={52} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontWeight: '600', fontSize: 16 }} numberOfLines={1}>{name}</Text>
          <Row gap={8}>
            {vip && (
              <LinearGradient colors={vip.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
                <Ionicons name="diamond" size={11} color="#fff" />
                <Text variant="caption" color="#fff" style={{ fontWeight: '800' }}>{vip.level}</Text>
              </LinearGradient>
            )}
            <Text variant="caption" muted>{visitTime(v.last_at)}</Text>
          </Row>
        </View>
      </Pressable>
      <Pressable onPress={onFollow} disabled={busy} accessibilityRole="button" accessibilityLabel={following ? `Unfollow ${name}` : `Follow ${name}`} hitSlop={6}
        style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: following ? c.glassFill : c.primary, borderWidth: following ? 1 : 0, borderColor: c.glassEdge }}>
        {busy ? <ActivityIndicator size="small" color={following ? c.primary : c.primaryText} />
          : <Ionicons name={following ? 'checkmark' : 'add'} size={22} color={following ? c.primary : c.primaryText} />}
      </Pressable>
    </Row>
  );
}
