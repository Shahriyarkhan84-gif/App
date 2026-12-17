import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressScale } from '@/components/Motion';
import { Button, GlassBlur, GlassSheen, Row, Text, type IconName } from '@/components/ui';
import { useFocusedAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';

// Owner console look: the Sunset coral kit on a glass surface (owner, 17 Dec 2026, reference video
// "Glassy Dashboard"): frosted, translucent cards over a soft coral ambient backdrop, instead of flat
// surfaces. Grouped sidebar with counts, a coral hero with a shield badge, glass number cards, the
// "Needs your decision" queue and system health.

/** A frosted glass card: real backdrop blur on iOS/web, a solid tint on Android. */
export function GlassPanel({ children, style, radius: r = 18 }: { children: ReactNode; style?: StyleProp<ViewStyle>; radius?: number }) {
  const { scheme } = useTheme();
  return (
    <View style={[{ borderRadius: r, borderWidth: 1, borderColor: scheme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.6)', backgroundColor: scheme === 'dark' ? 'rgba(30,20,28,0.55)' : 'rgba(255,255,255,0.62)', overflow: 'hidden' }, style]}>
      {Platform.OS !== 'android' && <GlassBlur intensity={46} tint={scheme === 'dark' ? 'dark' : 'light'} />}
      <GlassSheen radius={r} />
      {children}
    </View>
  );
}

/** The soft, colorful ambient wash behind the glass console (stands in for the reference's blurred photo). */
export function AdminBackdrop() {
  const { c, scheme } = useTheme();
  const base = scheme === 'dark' ? '#140A10' : '#FFF4EF';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: base, overflow: 'hidden' }}>
      <LinearGradient colors={[`${c.primary}3D`, 'transparent']} start={{ x: 0.1, y: 0 }} end={{ x: 0.7, y: 0.6 }} style={{ position: 'absolute', top: -120, left: -100, width: 520, height: 520, borderRadius: 260 }} />
      <LinearGradient colors={[`${c.accent}33`, 'transparent']} start={{ x: 0.9, y: 0.1 }} end={{ x: 0.3, y: 0.7 }} style={{ position: 'absolute', top: 60, right: -160, width: 480, height: 480, borderRadius: 240 }} />
      <LinearGradient colors={['#FFA14F2E', 'transparent']} start={{ x: 0.2, y: 1 }} end={{ x: 0.6, y: 0.2 }} style={{ position: 'absolute', bottom: -160, left: '20%', width: 560, height: 560, borderRadius: 280 }} />
    </View>
  );
}

export type QueueKey = 'Withdrawals' | 'Host applications' | 'Reports' | 'AI proposals' | 'Refunds' | 'Support';
export type QueueCounts = Record<QueueKey, number>;

/** The sidebar: sections in groups, each with an icon. */
export const NAV_GROUPS: { title: string; items: { name: string; icon: IconName }[] }[] = [
  { title: 'Overview', items: [{ name: 'Briefing', icon: 'home-outline' }] },
  { title: 'People', items: [{ name: 'Users', icon: 'person-outline' }, { name: 'Hosts', icon: 'videocam-outline' }, { name: 'Host applications', icon: 'checkbox-outline' }, { name: 'Agencies', icon: 'people-outline' }, { name: 'Resellers', icon: 'diamond-outline' }] },
  { title: 'Money', items: [{ name: 'Payments', icon: 'card-outline' }, { name: 'Withdrawals', icon: 'trending-up-outline' }, { name: 'Refunds', icon: 'return-down-back-outline' }, { name: 'Packages', icon: 'pricetags-outline' }] },
  { title: 'Content', items: [{ name: 'Live rooms', icon: 'eye-outline' }, { name: 'Events', icon: 'trophy-outline' }, { name: 'Gifts', icon: 'gift-outline' }, { name: 'Frames', icon: 'images-outline' }] },
  { title: 'Safety', items: [{ name: 'Reports', icon: 'shield-outline' }, { name: 'Support', icon: 'chatbubble-outline' }, { name: 'AI proposals', icon: 'sparkles-outline' }, { name: 'Word filters', icon: 'filter-outline' }, { name: 'Audit log', icon: 'list-outline' }] },
  { title: '', items: [{ name: 'Settings', icon: 'settings-outline' }] },
];

/** Total waiting for the owner across the queues. */
export function waitingTotal(counts: QueueCounts | null | undefined) {
  return counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
}

/** "Good morning / afternoon / evening" for the hour. */
export function greeting(hour: number) {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** How many items wait in each queue (head-only counts; RLS limits them to staff). */
export function useQueueCounts() {
  const supabase = useSupabase();
  return useFocusedAsync(async (): Promise<QueueCounts> => {
    const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
      const { count: n, error } = await q;
      if (error) throw error;
      return n ?? 0;
    };
    const head = { count: 'exact' as const, head: true };
    const [withdrawals, apps, reports, proposals, support, refunds] = await Promise.all([
      count(supabase.from('withdrawals').select('id', head).eq('status', 'requested')),
      count(supabase.from('host_applications').select('id', head).eq('status', 'in_review')),
      count(supabase.from('reports').select('id', head).in('status', ['open', 'reviewing'])),
      count(supabase.from('ai_actions').select('id', head).eq('status', 'proposed')),
      count(supabase.from('support_tickets').select('id', head).in('status', ['open', 'escalated'])),
      supabase.rpc('refund_requests_admin', { p_status: 'requested' }).then(({ data, error }) => { if (error) throw error; return Array.isArray(data) ? data.length : 0; }),
    ]);
    return { Withdrawals: withdrawals, 'Host applications': apps, Reports: reports, 'AI proposals': proposals, Support: support, Refunds: refunds };
  }, [], 'admin-queue-counts');
}

export function AdminSidebar({ section, onSelect, counts }: { section: string; onSelect: (s: string) => void; counts: QueueCounts | null | undefined }) {
  const { c, scheme } = useTheme();
  return (
    <View style={{ width: 260 }}>
      {Platform.OS !== 'android' && <GlassBlur intensity={46} tint={scheme === 'dark' ? 'dark' : 'light'} />}
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: scheme === 'dark' ? 'rgba(20,12,16,0.6)' : 'rgba(255,255,255,0.58)', borderRightWidth: 1, borderRightColor: scheme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.7)' }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 24, gap: 2 }}>
      <Text color={c.text} style={{ fontFamily: fonts.brand, fontSize: 24, lineHeight: 28 }}>zynalive</Text>
      <Text variant="caption" color={c.accent} style={{ marginBottom: 8 }}>Owner console</Text>
      {NAV_GROUPS.map((g) => (
        <View key={g.title || 'end'} style={{ gap: 2, marginTop: 12 }}>
          {!!g.title && <Text variant="caption" color={c.textFaint} style={{ paddingHorizontal: 12, marginBottom: 2 }}>{g.title}</Text>}
          {g.items.map((it) => {
            const on = section === it.name;
            const n = counts?.[it.name as QueueKey] ?? 0;
            return (
              <PressScale key={it.name} onPress={() => onSelect(it.name)} accessibilityRole="button" accessibilityState={{ selected: on }}
                accessibilityLabel={n ? `${it.name}, ${n} waiting` : it.name}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, minHeight: 40, borderRadius: 14, backgroundColor: on ? c.violetSurface : 'transparent' }}>
                <Ionicons name={it.icon} size={18} color={on ? c.accent : c.textMuted} />
                <Text variant="label" color={on ? c.text : c.textMuted} style={{ flex: 1, fontFamily: on ? fonts.bold : fonts.medium }}>{it.name}</Text>
                {n > 0 && (
                  <View style={{ minWidth: 20, paddingHorizontal: 6, height: 20, borderRadius: 10, backgroundColor: c.live, alignItems: 'center', justifyContent: 'center' }}>
                    <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 11 }}>{n > 99 ? '99+' : n}</Text>
                  </View>
                )}
              </PressScale>
            );
          })}
        </View>
      ))}
      </ScrollView>
    </View>
  );
}

/** Header card: the Sunset coral gradient with a shield badge (Figma "Admin console · B"). */
export function BriefingHero({ waiting, healthy, hasBriefing }: { waiting: number; healthy: boolean | null; hasBriefing: boolean }) {
  const { c } = useTheme();
  const title = waiting === 0 ? 'Nothing needs your decision' : `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} your decision`;
  const sub = [hasBriefing ? 'AI CEO briefing ready' : 'No AI CEO briefing yet', healthy === null ? null : healthy ? 'all health checks passing' : 'a health check is failing'].filter(Boolean).join(' · ');
  return (
    <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ minHeight: 180, borderRadius: 20, overflow: 'hidden' }}>
      <View style={{ padding: 28, gap: 6, maxWidth: 560 }}>
        <Row gap={10}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="shield-checkmark" size={20} color="#FFFFFF" />
          </View>
          <Text variant="label" color="#FFFFFF" style={{ opacity: 0.9 }}>{greeting(new Date().getHours())} · Owner · full access</Text>
        </Row>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 30, lineHeight: 36 }}>{title}</Text>
        <Text variant="bodySmall" color="#FFFFFF" style={{ opacity: 0.85 }}>{sub}</Text>
      </View>
    </LinearGradient>
  );
}

export type Kpi = { label: string; value: string; note?: string; tone?: 'good' | 'warn' | 'info' };

export function KpiRow({ items }: { items: Kpi[] }) {
  const { c } = useTheme();
  const tone = { good: c.success, warn: c.warning, info: c.accent };
  return (
    <Row gap={14} style={{ flexWrap: 'wrap' }}>
      {items.map((k) => (
        <GlassPanel key={k.label} radius={16} style={{ flexGrow: 1, flexBasis: 180 }}>
          <View style={{ padding: 16, gap: 2 }}>
            <Text variant="caption" color={c.textFaint}>{k.label}</Text>
            <Text color={c.text} style={{ fontFamily: fonts.brand, fontSize: 26, lineHeight: 32 }}>{k.value}</Text>
            {!!k.note && <Text variant="caption" color={tone[k.tone ?? 'info']}>{k.note}</Text>}
          </View>
        </GlassPanel>
      ))}
    </Row>
  );
}

const QUEUE_ROWS: { key: QueueKey; icon: IconName }[] = [
  { key: 'Withdrawals', icon: 'trending-up-outline' }, { key: 'Host applications', icon: 'checkbox-outline' }, { key: 'Reports', icon: 'shield-outline' },
  { key: 'AI proposals', icon: 'sparkles-outline' }, { key: 'Refunds', icon: 'return-down-back-outline' }, { key: 'Support', icon: 'chatbubble-outline' },
];

/** The owner's queue: each line opens its section. */
export function DecisionList({ counts, onOpen }: { counts: QueueCounts | null | undefined; onOpen: (s: QueueKey) => void }) {
  const { c } = useTheme();
  return (
    <GlassPanel>
      <View style={{ padding: 18, gap: 10 }}>
        <Text variant="h3">Needs your decision</Text>
        {QUEUE_ROWS.map(({ key, icon }) => {
          const n = counts?.[key] ?? 0;
          return (
            <Row key={key} gap={12} style={{ paddingHorizontal: 14, minHeight: 56, borderRadius: 12, backgroundColor: c.surfaceRaised }}>
              <Ionicons name={icon} size={20} color={c.accent} />
              <Text variant="label" style={{ flex: 1 }}>{key}</Text>
              <Text variant="bodySmall" color={n ? c.text : c.textFaint}>{n ? `${n} waiting` : 'None'}</Text>
              {n > 0 && <Button title="Review" size="sm" onPress={() => onOpen(key)} />}
            </Row>
          );
        })}
      </View>
    </GlassPanel>
  );
}

type HealthRun = { ran_at: string; ok: boolean; checks: { name: string; ok: boolean }[] };

/** Latest 5-minute health run (admins only by RLS). */
export function useLatestHealth() {
  const supabase = useSupabase();
  return useFocusedAsync(async () => {
    const { data, error } = await supabase.from('health_runs').select('ran_at,ok,checks').order('ran_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return (data as HealthRun | null) ?? null;
  }, [], 'admin-health');
}

export function HealthCard({ run }: { run: HealthRun | null | undefined }) {
  const { c } = useTheme();
  return (
    <GlassPanel>
      <View style={{ padding: 16, gap: 10 }}>
        <Text variant="label">System health · every 5 min</Text>
        {!run ? <Text variant="bodySmall" muted>No health check has run yet.</Text> : (
          <>
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              {run.checks.map((ch) => (
                <Row key={ch.name} gap={6} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: ch.ok ? 'rgba(52,199,137,0.15)' : 'rgba(255,90,97,0.15)' }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ch.ok ? c.success : c.danger }} />
                  <Text variant="caption" color={c.text}>{ch.name} · {ch.ok ? 'OK' : 'Problem'}</Text>
                </Row>
              ))}
            </Row>
            <Text variant="caption" color={c.textFaint}>Last run {new Date(run.ran_at).toLocaleTimeString()}</Text>
          </>
        )}
      </View>
    </GlassPanel>
  );
}
