import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PressScale } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Card, Chip, Coin, Row, Screen, Text } from '@/components/ui';
import { U, units } from '@/lib/brand';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { duration, type Period, periodRange, streamSeconds } from '@/lib/liveHistory';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { shortTime } from '@/lib/time';

type StreamRow = { id: string; title: string | null; started_at: string; ended_at: string | null; peak_viewers: number; gift_coins: number | null };
const PERIODS: [Period, string][] = [['week', 'This week'], ['lastWeek', 'Last week'], ['month', 'This month']];

/** Creator Center → Live history (Figma "Creator Center pages", picked A · Simple lists, 7 Nov): every live in a period, with its length and gifts. */
export default function LiveHistoryScreen() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const { profile, host, isHost } = useProfile();
  const [period, setPeriod] = useState<Period>('week');

  const { data, error, loading, reload, loadedAt } = useFocusedAsync(async () => {
    const { from, to } = periodRange(period);
    const r = await supabase.from('streams').select('id,title,started_at,ended_at,paused_seconds,peak_viewers,gift_coins')
      .eq('host_id', profile!.id).gte('started_at', from.toISOString()).lt('started_at', to.toISOString())
      .order('started_at', { ascending: false }).limit(200);
    if (r.error) throw r.error;
    const now = Date.now();
    const rows = ((r.data ?? []) as StreamRow[]).map((s) => ({ ...s, secs: streamSeconds(s, now) }));
    return { rows, seconds: rows.reduce((n, s) => n + s.secs, 0), gifts: rows.reduce((n, s) => n + (s.gift_coins ?? 0), 0) };
  }, [profile?.id, period], `live-history-${period}`);

  // Same rule as Creator Center: verification first.
  if (profile && (!isHost || host?.verification_status !== 'approved')) return <Redirect href="/hosting" />;

  return (
    <Screen edges={['bottom']}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Row gap={8}>
          {PERIODS.map(([k, l]) => <Chip key={k} label={l} selected={period === k} onPress={() => setPeriod(k)} />)}
        </Row>
      </View>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, loadedAt })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            <Row gap={8}>
              {[[duration(data.seconds), 'Live time'], [data.gifts.toLocaleString(), `${U.Spend} in gifts`]].map(([v, l]) => (
                <Card key={l} style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: fonts.display, fontSize: 22 }}>{v}</Text>
                  <Text variant="caption" muted>{l}</Text>
                </Card>
              ))}
            </Row>
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              {data.rows.length === 0 ? (
                <Text muted style={{ paddingVertical: 16, textAlign: 'center' }}>No lives in this period.</Text>
              ) : data.rows.map((s, i) => (
                <PressScale key={s.id} scaleTo={0.98} disabled={!s.ended_at} onPress={() => router.push({ pathname: '/host/summary', params: { streamId: s.id } })} accessibilityRole="button"
                  accessibilityLabel={`${s.title || 'Live stream'}, ${duration(s.secs)}, ${units(s.gift_coins ?? 0)} in gifts`}>
                  <Row gap={12} style={{ paddingVertical: 12, borderBottomWidth: i === data.rows.length - 1 ? 0 : 1, borderBottomColor: c.divider }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontWeight: '600' }} numberOfLines={1}>{s.title || 'Live stream'}</Text>
                      <Text variant="caption" faint>{s.ended_at ? shortTime(s.started_at) : 'Live now'} · {duration(s.secs)} · {s.peak_viewers ?? 0} peak</Text>
                    </View>
                    <Row gap={4}>
                      <Coin size={14} />
                      <Text variant="label" color={c.goldText}>{(s.gift_coins ?? 0).toLocaleString()}</Text>
                    </Row>
                  </Row>
                </PressScale>
              ))}
            </Card>
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
