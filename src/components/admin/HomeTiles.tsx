import { useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import type { QueueCounts, QueueKey } from '@/components/admin/Dashboard';
import { PressScale } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Row, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { formatMoney } from '@/lib/types';

// Home of the owner and admin consoles: design "C · Big tiles" (owner's pick, 24 Dec 2026).

type Money = { currency: string; amount_minor: number };
type Dashboard = {
  revenue_today: Money[];
  gifts_today: number;
  new_users_today: number;
  gift_weeks: { week: string; coins: number }[];
  payouts_due: { currency: string; hosts_minor: number; agencies_minor: number; owner_minor: number }[];
  top_hosts: { host_id: string; name: string | null; coins: number }[];
  reports: { id: string; reason: string; created_at: string }[];
};
type LiveRoom = { room_id: string; host_name: string | null; mode: string | null; viewers: number | null };

const DOTS = ['#FFB45C', '#7CC4FF', '#B79CFF', '#14B8A6'];
const BAR = '#7C3AED';
const num = (n: number) => n.toLocaleString();

function Tile({ title, children, style, onPress }: { title?: string; children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const box: ViewStyle = { borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.07)', padding: 20, gap: 8 };
  const body = (
    <>
      {!!title && <Text variant="label">{title}</Text>}
      {children}
    </>
  );
  if (!onPress) return <View style={[box, style]}>{body}</View>;
  return <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={[box, style]}>{body}</PressScale>;
}

function Stat({ label, value, note, warn, onPress }: { label: string; value: string; note?: string; warn?: boolean; onPress?: () => void }) {
  const { c } = useTheme();
  return (
    <Tile onPress={onPress} title={label} style={{ flexGrow: 1, flexBasis: '40%', justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 30, lineHeight: 36 }}>{value}</Text>
      {!!note && <Text variant="caption" color={warn ? c.warning : c.textMuted}>{note}</Text>}
    </Tile>
  );
}

/** A line drawn with plain views, so no chart library is added for one screen. */
function Line({ values, label }: { values: number[]; label: string }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const height = 110;
  const max = Math.max(1, ...values);
  const points = values.map((v, i) => ({ x: (i * width) / Math.max(1, values.length - 1), y: height - 4 - (v / max) * (height - 8) }));
  return (
    <View accessibilityLabel={label} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
      {width > 0 && points.slice(1).map((p, i) => {
        const a = points[i];
        const length = Math.hypot(p.x - a.x, p.y - a.y);
        return (
          <View key={i} style={{ position: 'absolute', left: (a.x + p.x) / 2 - length / 2, top: (a.y + p.y) / 2 - 1.5, width: length, height: 3, borderRadius: 2, backgroundColor: c.accent, transform: [{ rotate: `${Math.atan2(p.y - a.y, p.x - a.x)}rad` }] }} />
        );
      })}
    </View>
  );
}

function ListRows({ rows, empty }: { rows: { key: string; label: string; value: string }[]; empty: string }) {
  const { c } = useTheme();
  if (!rows.length) return <Text variant="bodySmall" muted>{empty}</Text>;
  return (
    <>
      {rows.map((r, i) => (
        <Row key={r.key} gap={10} style={{ minHeight: 34 }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: DOTS[i % DOTS.length] }} />
          <Text variant="bodySmall" numberOfLines={1} style={{ flex: 1 }}>{r.label}</Text>
          <Text variant="caption" color={c.textMuted}>{r.value}</Text>
        </Row>
      ))}
    </>
  );
}

function Payouts({ due }: { due: Dashboard['payouts_due'] }) {
  if (!due.length) return <Text variant="bodySmall" muted>No payouts waiting.</Text>;
  return (
    <>
      {due.map((d) => {
        const bars = [['Hosts', d.hosts_minor], ['Agencies', d.agencies_minor], ['Owner share', d.owner_minor]] as const;
        const max = Math.max(1, ...bars.map(([, v]) => v));
        return (
          <Row key={d.currency} gap={12} style={{ alignItems: 'flex-end' }}>
            {bars.map(([label, value]) => (
              <View key={label} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                <Text variant="caption">{formatMoney(value, d.currency)}</Text>
                <View style={{ alignSelf: 'stretch', height: 120, justifyContent: 'flex-end', borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)' }}>
                  <View style={{ height: (value / max) * 120, borderRadius: 10, backgroundColor: BAR }} />
                </View>
                <Text variant="caption" muted>{label}</Text>
              </View>
            ))}
          </Row>
        );
      })}
    </>
  );
}

export function HomeTiles({ owner, counts, onOpen }: { owner: boolean; counts: QueueCounts | null | undefined; onOpen: (s: QueueKey | 'Live rooms' | 'Admins & staff') => void }) {
  const supabase = useSupabase();
  const offline = useOffline();
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [stats, live, staff] = await Promise.all([
      rpc<Dashboard>(supabase, 'admin_dashboard', {}),
      rpc<LiveRoom[]>(supabase, 'admin_live_rooms', {}),
      owner ? rpc<{ id: string }[]>(supabase, 'list_staff_accounts', {}) : Promise.resolve(null),
    ]);
    return { stats, live, staff: staff?.length ?? 0 };
  }, [owner], 'admin-home');
  const waiting = (k: QueueKey) => (counts ? num(counts[k]) : '–');

  return (
    <View style={{ minHeight: data ? undefined : 240 }}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <View style={{ gap: 16 }}>
            <Row gap={16} style={{ flexWrap: 'wrap', alignItems: 'stretch' }}>
              <Tile title="Revenue today" style={{ flexGrow: 3, flexBasis: 320 }}>
                <Text style={{ fontFamily: fonts.brand, fontSize: 44, lineHeight: 52 }}>
                  {data.stats.revenue_today.length ? data.stats.revenue_today.map((m) => formatMoney(m.amount_minor, m.currency)).join(' + ') : 'None yet'}
                </Text>
                <Text variant="caption" muted>Gift coins per week, last 13 weeks</Text>
                <Line values={data.stats.gift_weeks.map((w) => w.coins)} label={`Gift coins per week: ${data.stats.gift_weeks.map((w) => num(w.coins)).join(', ')}`} />
              </Tile>
              <Row gap={16} style={{ flexGrow: 3, flexBasis: 360, flexWrap: 'wrap', alignItems: 'stretch' }}>
                <Stat label="Live rooms now" value={num(data.live.length)} note={`Party rooms: ${num(data.live.filter((r) => r.mode === 'voice' || r.mode === 'video').length)}`} onPress={() => onOpen('Live rooms')} />
                <Stat label="Gifts sent today" value={num(data.stats.gifts_today)} />
                <Stat label="New users today" value={num(data.stats.new_users_today)} />
                <Stat label="Withdrawals waiting" value={waiting('Withdrawals')} note={counts?.Withdrawals ? 'Needs review' : undefined} warn onPress={() => onOpen('Withdrawals')} />
              </Row>
              <Tile title="Live now" style={{ flexGrow: 1, flexBasis: 240 }} onPress={() => onOpen('Live rooms')}>
                <ListRows empty="Nobody is live." rows={data.live.slice(0, 5).map((r) => ({ key: r.room_id, label: r.host_name ?? 'Host', value: num(r.viewers ?? 0) }))} />
              </Tile>
            </Row>
            <Row gap={16} style={{ flexWrap: 'wrap', alignItems: 'stretch' }}>
              <Tile title="Payouts due" style={{ flexGrow: 1, flexBasis: 300 }} onPress={() => onOpen('Withdrawals')}>
                <Payouts due={data.stats.payouts_due} />
              </Tile>
              <Tile title="Top hosts · 7 days" style={{ flexGrow: 1, flexBasis: 280 }}>
                <ListRows empty="No gifts this week." rows={data.stats.top_hosts.map((h) => ({ key: h.host_id, label: h.name ?? 'Host', value: `${num(h.coins)} coins` }))} />
              </Tile>
              <Tile title="Reports to review" style={{ flexGrow: 1, flexBasis: 300 }} onPress={() => onOpen('Reports')}>
                <ListRows empty="No open reports." rows={data.stats.reports.map((r) => ({ key: r.id, label: r.reason, value: new Date(r.created_at).toLocaleDateString() }))} />
              </Tile>
              {owner ? (
                <Tile title="Your team" style={{ flexGrow: 1, flexBasis: 220 }} onPress={() => onOpen('Admins & staff')}>
                  <ListRows empty="" rows={[{ key: 'staff', label: 'Staff accounts', value: num(data.staff) }, { key: 'ai', label: 'AI proposals', value: waiting('AI proposals') }]} />
                </Tile>
              ) : (
                <Tile title="Support" style={{ flexGrow: 1, flexBasis: 220 }} onPress={() => onOpen('Support')}>
                  <ListRows empty="" rows={[{ key: 'support', label: 'Open tickets', value: waiting('Support') }, { key: 'hosts', label: 'Host applications', value: waiting('Host applications') }]} />
                </Tile>
              )}
            </Row>
          </View>
        )}
      </StateView>
    </View>
  );
}
