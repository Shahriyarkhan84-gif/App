import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/Motion';
import { GlassBlur, GlassPanel, GlowBackdrop, Row, Text, type IconName } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useFocusedAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';

// Shared pieces of the consoles. Owner and admin: top tabs and big tiles (`ConsoleTabs` here,
// `HomeTiles.tsx`; design "C · Big tiles", owner's pick 24 Dec 2026). Agency and reseller keep the
// glass sidebar, KPI cards and action queue below, each with its own accent (`ROLE_ACCENT`).

export { GlassPanel };

export type ConsoleRole = 'owner' | 'admin' | 'agency' | 'reseller';

/** Each console's own accent gradient, used by `AdminBackdrop`/`BriefingHero`/`KpiStrip`/`KpiChipRow`. */
export const ROLE_ACCENT: Record<ConsoleRole, readonly [string, string]> = {
  owner: ['#9333EA', '#6D28D9'],
  admin: ['#22D3EE', '#0E7490'],
  agency: ['#FBBF24', '#B45309'],
  reseller: ['#34D399', '#047857'],
};

export function AdminBackdrop({ role = 'admin' }: { role?: ConsoleRole }) {
  return <GlowBackdrop tint={ROLE_ACCENT[role]} />;
}

export type QueueKey = 'Withdrawals' | 'Host applications' | 'Reports' | 'AI proposals' | 'Refunds' | 'Support';
export type QueueCounts = Record<QueueKey, number>;

export type NavItem = { name: string; icon: IconName; sections: string[] };
export type NavGroup = { title: string; items: NavItem[] };

const tab = (name: string, icon: IconName, sections: string[]): NavItem => ({ name, icon, sections });

/** The top tabs of the owner and admin consoles (design "C · Big tiles", owner's pick, 24 Dec 2026).
 * Each tab holds existing `AdminConsole` sections; the owner also gets "Team" and "Reports" (the
 * Figma Option B tabbed Reports & Analytics screen, owner's pick, 24 Dec 2026). */
export function navGroups(owner: boolean): NavGroup[] {
  return [{ title: '', items: [
    tab('Home', 'home-outline', ['Briefing']),
    tab('People', 'person-outline', ['Users', 'Hosts', 'Host applications', 'Agencies', 'Resellers']),
    tab('Money', 'card-outline', ['Payments', 'Withdrawals', 'Refunds', 'Packages']),
    tab('Live', 'videocam-outline', ['Live rooms', 'Events']),
    tab('Gifts', 'gift-outline', ['Gifts', 'Frames']),
    tab('Safety', 'shield-outline', ['Reports', 'Support', 'AI proposals', 'Word filters', 'Audit log']),
    ...(owner ? [tab('Team', 'key-outline', ['Admins & staff', 'Security & 2FA'])] : []),
    ...(owner ? [tab('Reports & Analytics', 'bar-chart-outline', ['Analytics'])] : []),
    tab('Settings', 'settings-outline', ['Settings']),
  ] }];
}

/** The top tab row; a red number shows what is waiting inside a tab. */
export function ConsoleTabs({ owner, section, counts, onSelect }: { owner: boolean; section: string; counts: QueueCounts | null | undefined; onSelect: (s: string) => void }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
      {navGroups(owner)[0].items.map((it) => {
        const on = it.sections.includes(section);
        const n = itemCount(it, counts);
        return (
          <PressScale key={it.name} onPress={() => onSelect(it.sections[0])} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={n ? `${it.name}, ${n} waiting` : it.name}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, minHeight: 44, borderRadius: 22, backgroundColor: on ? '#7C3AED' : 'rgba(255,255,255,0.08)' }}>
            <Text variant="label" color={c.text}>{it.name}</Text>
            {n > 0 && (
              <View style={{ minWidth: 20, paddingHorizontal: 6, height: 20, borderRadius: 10, backgroundColor: c.live, alignItems: 'center', justifyContent: 'center' }}>
                <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 11 }}>{n > 99 ? '99+' : n}</Text>
              </View>
            )}
          </PressScale>
        );
      })}
    </ScrollView>
  );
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

/** Sum of the queue badge across every section a nav item covers (0 if none are queues). */
function itemCount(it: NavItem, counts: QueueCounts | null | undefined) {
  return it.sections.reduce((sum, s) => sum + (counts?.[s as QueueKey] ?? 0), 0);
}

export function AdminSidebar({ section, onSelect, counts, groups }: { section: string; onSelect: (s: string) => void; counts: QueueCounts | null | undefined; /** The agency or reseller console's own nav. */ groups: NavGroup[] }) {
  const { c, scheme } = useTheme();
  return (
    <View style={{ width: 260 }}>
      {Platform.OS !== 'android' && <GlassBlur intensity={46} tint={scheme === 'dark' ? 'dark' : 'light'} />}
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: scheme === 'dark' ? 'rgba(20,12,16,0.6)' : 'rgba(255,255,255,0.58)', borderRightWidth: 1, borderRightColor: scheme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.7)' }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 20, gap: 2 }}>
      {groups.map((g) => (
        <View key={g.title || 'end'} style={{ gap: 2, marginTop: 12 }}>
          {!!g.title && <Text variant="caption" color={c.textFaint} style={{ paddingHorizontal: 12, marginBottom: 2 }}>{g.title}</Text>}
          {g.items.map((it) => {
            const on = it.sections.includes(section);
            const n = itemCount(it, counts);
            const empty = it.sections.length === 0;
            return (
              <PressScale key={it.name}
                onPress={() => (empty ? Alert.alert(it.name, 'Not built yet — no screen behind this item.') : onSelect(it.sections[0]))}
                accessibilityRole="button" accessibilityState={{ selected: on, disabled: empty }}
                accessibilityLabel={n ? `${it.name}, ${n} waiting` : it.name}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, minHeight: 40, borderRadius: 14, backgroundColor: on ? c.violetSurface : 'transparent', opacity: empty ? 0.5 : 1 }}>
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

/** When the active nav item covers more than one section, a sub-tab row switches between them —
 * the same chip pattern `AgenciesSection`/`SupportSection` already use for their own internal tabs. */
export function SectionSubTabs({ items, section, onSelect }: { items: NavItem[]; section: string; onSelect: (s: string) => void }) {
  const active = items.find((it) => it.sections.includes(section));
  if (!active || active.sections.length < 2) return null;
  return (
    <Row gap={8} style={{ flexWrap: 'wrap', paddingHorizontal: 16, paddingTop: 12 }}>
      {active.sections.map((s) => (
        <PressScale key={s} onPress={() => onSelect(s)} accessibilityRole="tab" accessibilityState={{ selected: section === s }}>
          <SubTabChip label={s} selected={section === s} />
        </PressScale>
      ))}
    </Row>
  );
}

export function SubTabChip({ label, selected }: { label: string; selected: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ paddingHorizontal: 14, minHeight: 34, justifyContent: 'center', borderRadius: 999, backgroundColor: selected ? c.accent : c.violetSurface }}>
      <Text variant="label" color={selected ? c.primaryText : c.textMuted}>{label}</Text>
    </View>
  );
}

export type Kpi = { label: string; value: string; note?: string; tone?: 'good' | 'warn' | 'info' };

/** A single soft rounded KPI card with a subtle role-gradient tint behind the glass (shared by
 * `KpiStrip` and `KpiChipRow`; "Soft gradient cards", 19 Dec 2026 — replaces the old plain inline
 * strip/chips, which had no tint at all). */
function KpiCard({ item: k, role, minWidth }: { item: Kpi; role: ConsoleRole; minWidth?: number }) {
  const { c } = useTheme();
  const tone = { good: c.success, warn: c.warning, info: c.accent };
  const [a, b] = ROLE_ACCENT[role];
  return (
    <GlassPanel radius={16} style={{ minWidth }}>
      <LinearGradient pointerEvents="none" colors={[`${a}26`, `${b}0D`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={{ paddingVertical: 12, paddingHorizontal: 16, gap: 3 }}>
        <Text variant="caption" color={c.textFaint}>{k.label.toUpperCase()}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 19 }} color={c.text}>{k.value}</Text>
        {!!k.note && <Text variant="caption" color={tone[k.tone ?? 'info']}>{k.note}</Text>}
      </View>
    </GlassPanel>
  );
}

/** Option B (owner picked 18 Dec 2026, all four consoles): KPIs as a row of soft gradient-tinted
 * cards (refined 19 Dec 2026 from a single plain inline strip) so the action queue below is still
 * the dominant element, without going back to big flat glass tiles. */
export function KpiStrip({ items, role = 'owner' }: { items: Kpi[]; role?: ConsoleRole }) {
  return (
    <Row gap={10} style={{ flexWrap: 'wrap' }}>
      {items.map((k) => <KpiCard key={k.label} item={k} role={role} minWidth={150} />)}
    </Row>
  );
}

/** Option B mobile pattern (owner picked 18 Dec 2026, "B" for all four consoles): KPIs scroll
 * horizontally as gradient-tinted glass cards on phone-width screens, instead of wrapping into
 * multiple rows. */
export function KpiChipRow({ items, role = 'owner' }: { items: Kpi[]; role?: ConsoleRole }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 4 }}>
      {items.map((k) => <KpiCard key={k.label} item={k} role={role} minWidth={108} />)}
    </ScrollView>
  );
}

export type Severity = 'high' | 'medium' | 'low' | 'ok';

export type QueueRow = { key: string; icon: IconName; label: string; detail: string; severity: Severity; onPress?: () => void };

/** Severity-colored, urgency-ranked list — the dominant element of every console's dashboard home page
 * under Option B. Shared visual across owner/admin/agency/reseller; each console supplies its own rows. */
export function ActionQueue({ title, rows }: { title: string; rows: QueueRow[] }) {
  const { c } = useTheme();
  const sevColor: Record<Severity, string> = { high: c.danger, medium: c.warning, low: c.accent, ok: c.success };
  return (
    <GlassPanel>
      <View style={{ padding: 18, gap: 10 }}>
        <Text variant="h3">{title}</Text>
        {rows.length === 0 && <Text variant="bodySmall" muted>Nothing waiting.</Text>}
        {rows.map((r) => (
          <PressScale key={r.key} onPress={r.onPress} disabled={!r.onPress}
            accessibilityRole="button" accessibilityLabel={`${r.label}, ${r.detail}, ${r.severity}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 56, borderRadius: 12, backgroundColor: c.surfaceRaised, opacity: r.onPress ? 1 : 0.9 }}>
            <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: sevColor[r.severity] }} />
            <Ionicons name={r.icon} size={20} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text variant="label">{r.label}</Text>
              <Text variant="caption" color={c.textMuted}>{r.detail}</Text>
            </View>
            <Text variant="caption" color={sevColor[r.severity]} style={{ fontFamily: fonts.bold, textTransform: 'uppercase' }}>{r.severity}</Text>
          </PressScale>
        ))}
      </View>
    </GlassPanel>
  );
}

type MobileDashboardTab = 'Overview' | 'Queue' | 'Health';

/** Option B mobile dashboard home (owner picked 18 Dec 2026, "B" for all four consoles): segmented
 * Overview/Queue/Health tabs — defaulting to Queue, the actionable one — plus the horizontal KPI chip
 * row above them. Replaces the wide-screen stacked layout on phone-width screens; `health` is omitted
 * where a console has no health check (agency, reseller), which also drops the Health tab. */
export function MobileBriefing({ kpis, overview, queueTitle, queueRows, health, role = 'owner' }: {
  kpis: Kpi[];
  overview: ReactNode;
  queueTitle: string;
  queueRows: QueueRow[];
  health?: ReactNode;
  role?: ConsoleRole;
}) {
  const tabs: MobileDashboardTab[] = health ? ['Overview', 'Queue', 'Health'] : ['Overview', 'Queue'];
  const [tab, setTab] = useState<MobileDashboardTab>('Queue');
  return (
    <View style={{ gap: 14 }}>
      <Row gap={8}>
        {tabs.map((t) => (
          <PressScale key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
            <SubTabChip label={t} selected={tab === t} />
          </PressScale>
        ))}
      </Row>
      <KpiChipRow items={kpis} role={role} />
      {tab === 'Overview' && overview}
      {tab === 'Queue' && <ActionQueue title={queueTitle} rows={queueRows} />}
      {tab === 'Health' && health}
    </View>
  );
}

const QUEUE_ROWS: { key: QueueKey; icon: IconName }[] = [
  { key: 'Withdrawals', icon: 'trending-up-outline' }, { key: 'Host applications', icon: 'checkbox-outline' }, { key: 'Reports', icon: 'shield-outline' },
  { key: 'AI proposals', icon: 'sparkles-outline' }, { key: 'Refunds', icon: 'return-down-back-outline' }, { key: 'Support', icon: 'chatbubble-outline' },
];

/** Fixed per-queue severity when something is waiting (owner, 18 Dec 2026): money approvals and safety
 * reports rank highest since they're the most time-sensitive; zero waiting is always 'ok'. */
const QUEUE_SEVERITY_WHEN_WAITING: Record<QueueKey, Severity> = {
  Withdrawals: 'high', Reports: 'high', Refunds: 'medium', 'Host applications': 'medium', Support: 'medium', 'AI proposals': 'low',
};

export function queueSeverity(key: QueueKey, count: number): Severity {
  return count > 0 ? QUEUE_SEVERITY_WHEN_WAITING[key] : 'ok';
}

const SEVERITY_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1, ok: 0 };

/** The owner/admin queue rows, ranked most urgent first (pure — unit-tested in Dashboard.test.ts). */
export function rankedQueue(counts: QueueCounts | null | undefined) {
  return QUEUE_ROWS.map(({ key, icon }) => {
    const n = counts?.[key] ?? 0;
    return { key, icon, label: key, detail: n ? `${n} waiting` : 'None', severity: queueSeverity(key, n), count: n };
  }).sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.count - a.count);
}

/** The owner/admin queue: each line opens its section. */
export function DecisionList({ counts, onOpen }: { counts: QueueCounts | null | undefined; onOpen: (s: QueueKey) => void }) {
  const rows = rankedQueue(counts).map((r) => ({ ...r, onPress: r.count > 0 ? () => onOpen(r.key) : undefined }));
  return <ActionQueue title="Needs your decision" rows={rows} />;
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
