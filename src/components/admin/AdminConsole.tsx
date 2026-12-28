import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AuditLogSection, FramesSection, GiftsSection, PackagesSection, WordFiltersSection } from '@/components/admin/CatalogSections';
import { HostsSection, LiveRoomsSection, PaymentsSection, UsersSection } from '@/components/admin/ConsoleSections';
import { ConsoleTabs, DecisionList, HealthCard, navGroups, SectionSubTabs, useLatestHealth, useQueueCounts, type QueueKey } from '@/components/admin/Dashboard';
import { ConsoleTopNav } from '@/components/admin/ConsoleTopNav';
import { HomeTiles } from '@/components/admin/HomeTiles';
import { AdminCard, listStyle, useAct } from '@/components/admin/shared';
import { PortalNoAccess } from '@/components/PortalNoAccess';
import { resolveState, StateView } from '@/components/StateView';
import { Button, Card, Chip, Input, Row, Screen, Sheet, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { Alert } from '@/lib/alert';
import { enforceInRoom, invokeFn, rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { EVENT_SELECT, eventPhase, type AppEvent, type EventReward } from '@/lib/events';
import { displayName, formatMoney } from '@/lib/types';
import type { AppRole } from '@/lib/types';

type Domain = { status: 'green' | 'amber' | 'red'; headline: string; highlights: string[]; risks: string[]; recommendations: string[] };
type Briefing = {
  id: number;
  headline: string;
  summary: string;
  created_at: string;
  data: {
    briefing: { priorities: string[]; owner_decisions: string[] };
    domains: Record<string, Domain>;
    kpis: { users?: { dau: number; mau: number; new_24h: number; d7_retention_pct: number | null }; streaming?: { live_now: number; viewers_now: number } };
  };
};

const ADMIN_SECTIONS = ['Briefing', 'Users', 'Hosts', 'Live rooms', 'Payments', 'Packages', 'Gifts', 'Frames', 'Word filters', 'Audit log', 'Refunds', 'Withdrawals', 'Reports', 'Support', 'Host applications', 'Agencies', 'Resellers', 'Events', 'AI proposals', 'Settings'] as const;
/** Owner-only, on top of every admin section (owner console · h1.zynalive.com, 17 Dec 2026). */
const OWNER_SECTIONS = ['Admins & staff', 'Security & 2FA', 'Analytics'] as const;
type Section = (typeof ADMIN_SECTIONS)[number] | (typeof OWNER_SECTIONS)[number];
const DOMAIN_TITLES: Record<string, string> = { finance_ai: 'Finance AI', economy_ai: 'Economy AI', streaming_ai: 'Streaming AI' };

/**
 * The console behind both admin.zynalive.com (`variant="admin"`, every staff admin) and
 * h1.zynalive.com (`variant="owner"`, the owner only, Figma "Owner portal · Neon command"): the
 * owner console is every admin section plus "Admins & staff" and "Security & 2FA" on top — never a
 * separate rebuild ("never duplicate what exists", AGENTS.md). Web only: the phone app links out.
 */
export function AdminConsole({ variant = 'admin' }: { variant?: 'admin' | 'owner' }) {
  const owner = variant === 'owner';
  const { isPlatformAdmin, isOwner, profile } = useProfile();
  const allowed = owner ? isOwner : isPlatformAdmin;
  const [section, setSection] = useState<Section>('Briefing');
  const queue = useQueueCounts();
  // On admin.zynalive.com / h1.zynalive.com "/" leads back here, so someone without access gets a
  // clear "no access" page (with Sign out) instead of a redirect loop.
  if (profile && !allowed) {
    return owner
      ? <PortalNoAccess title="No access" body="The owner console is only for the Zynalive owner." />
      : <PortalNoAccess title="No access" body="The admin console is only for Zynalive owners and staff." />;
  }
  const sections: readonly Section[] = owner ? [...ADMIN_SECTIONS, ...OWNER_SECTIONS] : ADMIN_SECTIONS;
  const body = (
    <View style={{ flex: 1 }}>
      {section === 'Briefing' && <BriefingSection counts={queue.data} onOpen={(s) => setSection(s)} owner={owner} />}
      {section === 'Admins & staff' && <AdminsStaffSection />}
      {section === 'Security & 2FA' && <SecurityTwoStepSection />}
      {section === 'Analytics' && <AnalyticsSection />}
      {section === 'Users' && <UsersSection variant={variant} />}
      {section === 'Hosts' && <HostsSection />}
      {section === 'Live rooms' && <LiveRoomsSection />}
      {section === 'Payments' && <PaymentsSection />}
      {section === 'Packages' && <PackagesSection />}
      {section === 'Gifts' && <GiftsSection />}
      {section === 'Frames' && <FramesSection />}
      {section === 'Word filters' && <WordFiltersSection />}
      {section === 'Audit log' && <AuditLogSection />}
      {section === 'Host applications' && <HostApplicationsSection />}
      {section === 'Agencies' && <AgenciesSection />}
      {section === 'Resellers' && <ResellersSection />}
      {section === 'Events' && <EventsSection />}
      {section === 'AI proposals' && <ProposalsSection />}
      {section === 'Reports' && <ReportsSection />}
      {section === 'Refunds' && <RefundsSection />}
      {section === 'Support' && <SupportSection />}
      {section === 'Withdrawals' && <WithdrawalsSection />}
      {section === 'Settings' && <SettingsSection />}
    </View>
  );
  const navTitle = owner ? 'Owner console · h1.zynalive.com' : 'Admin console · admin.zynalive.com';
  const allItems = navGroups(owner).flatMap((g) => g.items);
  const select = (s: string) => { if ((sections as readonly string[]).includes(s)) setSection(s as Section); };
  return (
    <Screen edges={[]}>
      <ConsoleTopNav title={navTitle} />
      <ConsoleTabs owner={owner} section={section} counts={queue.data} onSelect={select} />
      <SectionSubTabs items={allItems} section={section} onSelect={select} />
      <View style={{ flex: 1, paddingTop: 12 }}>{body}</View>
    </Screen>
  );
}

const ROLE_LABELS: Record<AppRole, string> = { USER: 'User', HOST: 'Host', AGENCY_MEMBER: 'Agency member', AGENCY_ADMIN: 'Agency admin', OWNER_ADMIN: 'Owner', SUPER_ADMIN: 'Super admin' };
type StaffRow = { id: string; display_name: string | null; username: string | null; user_number: number | null; role: AppRole; status: string; created_at: string };

/**
 * Owner-only: every admin/staff account and its role, with a role change. Never OWNER_ADMIN itself
 * (that stays a manual, database-level change) and never yourself (set_user_role enforces both).
 */
/** Owner-only: create a brand-new staff login (Supabase Auth email + a one-time temporary
 * password) at a role the owner picks. Server-checked (internal_owner_create_staff_id): never
 * OWNER_ADMIN, owner-only, same rule as set_user_role. Lives in a Sheet opened from "+ Create staff
 * ID" (owner's pick, Figma option 3: the staff list is the primary view, not a form sitting over
 * it) — on success it swaps its own content for the one-time credentials rather than closing. */
function CreateStaffIdSheet({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: () => void }) {
  const supabase = useSupabase();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Extract<AppRole, 'SUPER_ADMIN' | 'AGENCY_ADMIN' | 'AGENCY_MEMBER'>>('AGENCY_ADMIN');
  const [created, setCreated] = useState<{ name: string | null; email: string; password: string } | null>(null);
  const ok = !!name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const create = async () => {
    setBusy(true);
    try {
      const result = await invokeFn<{ name: string | null; email: string; password: string }>(supabase, 'admin-create-staff-id', {
        display_name: name.trim(), email: email.trim(), role,
      });
      setCreated(result);
      setName('');
      setEmail('');
      onCreated();
    } catch (e) {
      Alert.alert('Could not create the login', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  const done = () => {
    setCreated(null);
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={created ? done : onClose} title={created ? 'New staff login' : 'Create staff ID'}>
      {created ? (
        <View style={{ gap: 10 }}>
          <Text muted>Give this to {created.name ?? 'them'} privately. The password is shown only once and stored nowhere — ask them to change it after signing in.</Text>
          <Text selectable variant="label">{created.email}</Text>
          <Text selectable variant="h2" style={{ fontFamily: 'monospace', letterSpacing: 1 }}>{created.password}</Text>
          <Button title="Done" onPress={done} />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text muted>A new login for admin./agency./reseller.zynalive.com — never the owner console.</Text>
          <Input label="Name" value={name} onChangeText={setName} placeholder="Full name" />
          <Input label="Email" value={email} onChangeText={setEmail} placeholder="name@zynalive.com" keyboardType="email-address" autoCapitalize="none" />
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {(['SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER'] as const).map((r) => (
              <Chip key={r} label={ROLE_LABELS[r]} selected={role === r} onPress={() => setRole(r)} />
            ))}
          </Row>
          <Button title="Create" disabled={!ok || offline} loading={busy} onPress={() => void create()} />
        </View>
      )}
    </Sheet>
  );
}

/** Keys match supabase/migrations/20261228000000_withdrawals_admin_permission.sql's check
 * constraint (which added 'withdrawals' to 20261226230000's original five). Unlike those five,
 * withdrawals is never auto-granted anywhere -- the owner's bug list (28 Dec 2026, item 3) was
 * that this screen had no way to grant it at all, even though set_admin_permissions() already
 * accepted it. */
const ADMIN_PERMISSIONS = ['users', 'hosts', 'agencies', 'moderation', 'support', 'withdrawals'] as const;
type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];
const PERMISSION_LABELS: Record<AdminPermission, string> = { users: 'Users', hosts: 'Hosts', agencies: 'Agencies', moderation: 'Moderation', support: 'Support', withdrawals: 'Withdrawals' };

function AdminsStaffSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const { profile } = useProfile();
  const [createOpen, setCreateOpen] = useState(false);
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<StaffRow[]>(supabase, 'list_staff_accounts', {}), []);
  const superAdminIds = (data ?? []).filter((s) => s.role === 'SUPER_ADMIN').map((s) => s.id);
  const { data: permsByUser, reload: reloadPerms } = useFocusedAsync(async () => {
    const entries = await Promise.all(superAdminIds.map(async (id) =>
      [id, await rpc<AdminPermission[]>(supabase, 'admin_permissions_for', { p_user: id })] as const));
    return Object.fromEntries(entries) as Record<string, AdminPermission[]>;
  }, [superAdminIds.join(',')]);
  const togglePermission = (userId: string, current: AdminPermission[], perm: AdminPermission) => {
    const next = current.includes(perm) ? current.filter((p) => p !== perm) : [...current, perm];
    void act('set_admin_permissions', { p_user: userId, p_permissions: next }, reloadPerms);
  };
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No staff accounts yet' } })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <Text muted style={{ flexShrink: 1 }}>Owner outranks everyone: only the owner can change a role here, and no one — including this page — can change the owner&apos;s own role.</Text>
          <Button title="+ Create staff ID" size="sm" disabled={offline} onPress={() => setCreateOpen(true)} />
        </Row>
        <CreateStaffIdSheet visible={createOpen} onClose={() => setCreateOpen(false)} onCreated={reload} />
        {(data ?? []).map((s) => (
          <Card key={s.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="h3" style={{ flexShrink: 1 }}>{s.display_name ?? s.username ?? 'Staff'}</Text>
              <Text variant="label" color={s.role === 'OWNER_ADMIN' ? c.gold : c.accent}>{ROLE_LABELS[s.role]}</Text>
            </Row>
            <Text variant="caption" muted>ID {s.user_number ?? '—'} · {s.status} · staff since {new Date(s.created_at).toLocaleDateString()}</Text>
            {s.role !== 'OWNER_ADMIN' && s.id !== profile?.id && (
              <Row gap={8} style={{ flexWrap: 'wrap' }}>
                {(['SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER'] as AppRole[]).filter((r) => r !== s.role).map((r) => (
                  <Button key={r} title={`Make ${ROLE_LABELS[r]}`} size="sm" variant="secondary" disabled={offline}
                    onPress={() => Alert.alert(`Make ${s.display_name ?? 'this account'} ${ROLE_LABELS[r]}?`, 'They keep access until they next sign in.',
                      [{ text: 'Cancel', style: 'cancel' }, { text: 'Change role', onPress: () => void act('set_user_role', { p_user: s.id, p_role: r }, reload) }])} />
                ))}
              </Row>
            )}
            {s.role === 'SUPER_ADMIN' && (
              <View style={{ gap: 4 }}>
                <Text variant="caption" muted>Admin areas (unchecked areas are hidden from them)</Text>
                <Row gap={8} style={{ flexWrap: 'wrap' }}>
                  {ADMIN_PERMISSIONS.map((perm) => (
                    <Chip key={perm} label={PERMISSION_LABELS[perm]} selected={(permsByUser?.[s.id] ?? []).includes(perm)}
                      onPress={offline ? undefined : () => togglePermission(s.id, permsByUser?.[s.id] ?? [], perm)} />
                  ))}
                </Row>
              </View>
            )}
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

/** Owner-only: whether admin./agency./reseller./h1.zynalive.com require a password + authenticator code. */
function SecurityTwoStepSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('platform_settings').select('value').eq('key', 'staff_two_step').maybeSingle();
    if (error) throw error;
    return (data?.value as { enforced: boolean } | undefined) ?? { enforced: false };
  }, []);
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Card>
          <Text variant="h3">Two-step verification for staff</Text>
          <Text muted>
            {data?.enforced ? 'On' : 'Off'} — admin, agency, reseller and owner console sign-ins need a password and a code from an authenticator app once this is on.
            Turning it on needs your own session to have already passed a second factor, so you can&apos;t lock yourself out.
          </Text>
          {data?.enforced ? (
            <Button title="Turn off" variant="secondary" disabled={offline}
              onPress={() => Alert.alert('Turn off two-step verification?', 'Staff sign-ins only need a password again.',
                [{ text: 'Cancel', style: 'cancel' }, { text: 'Turn off', style: 'destructive', onPress: () => void act('set_staff_two_step', { p_enforced: false }, reload) }])} />
          ) : (
            <Button title="Turn on" disabled={offline}
              onPress={() => Alert.alert('Turn on two-step verification?', 'Every staff sign-in (including yours, next time) will need a code from an authenticator app.',
                [{ text: 'Cancel', style: 'cancel' }, { text: 'Turn on', onPress: () => void act('set_staff_two_step', { p_enforced: true }, reload) }])} />
          )}
          <Text variant="caption" color={c.textFaint}>Set up your own authenticator app first at Settings → Account → Two-step verification.</Text>
        </Card>
      </ScrollView>
    </StateView>
  );
}

function BriefingSection({ counts, onOpen, owner }: { counts: Record<QueueKey, number> | null | undefined; onOpen: (s: QueueKey | 'Live rooms' | 'Admins & staff') => void; owner: boolean }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('ai_reports').select('*').eq('kind', 'ceo_briefing').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data as Briefing | null;
  }, []);
  const statusColor = { green: c.success, amber: c.warning, red: c.danger };
  const health = useLatestHealth();
  const briefingBody = !data ? (
    <Text muted>No briefing yet — the AI CEO publishes one every hour once the agents worker is running.</Text>
  ) : (
    <>
      <Card>
        <Text variant="caption" muted>AI CEO · {new Date(data.created_at).toLocaleString()}</Text>
        <Text variant="h2">{data.headline}</Text>
        <Text>{data.summary}</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          {data.data.kpis.users && <Text variant="label" muted>DAU {data.data.kpis.users.dau} · MAU {data.data.kpis.users.mau} · new {data.data.kpis.users.new_24h} · D7 {data.data.kpis.users.d7_retention_pct ?? '–'}%</Text>}
          {data.data.kpis.streaming && <Text variant="label" muted>Live now {data.data.kpis.streaming.live_now} · {data.data.kpis.streaming.viewers_now} watching</Text>}
        </Row>
      </Card>
      <Card>
        <Text variant="h3">Priorities</Text>
        {data.data.briefing.priorities.map((p, i) => <Text key={i}>{i + 1}. {p}</Text>)}
      </Card>
      {data.data.briefing.owner_decisions.length > 0 && (
        <Card style={{ borderColor: c.warning }}>
          <Text variant="h3">Needs your decision</Text>
          {data.data.briefing.owner_decisions.map((d, i) => <Text key={i}>• {d}</Text>)}
        </Card>
      )}
      {Object.entries(data.data.domains).map(([key, d]) => (
        <Card key={key}>
          <Row>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: statusColor[d.status] }} />
            <Text variant="label">{DOMAIN_TITLES[key] ?? key} · {d.status === 'green' ? 'OK' : d.status === 'amber' ? 'Watch' : 'Problem'}</Text>
          </Row>
          <Text variant="h3">{d.headline}</Text>
          {d.highlights.map((h, i) => <Text key={`h${i}`} muted>• {h}</Text>)}
          {d.risks.map((r, i) => <Row key={`r${i}`} gap={6}><Ionicons name="warning" size={14} color={c.danger} /><Text color={c.danger} style={{ flexShrink: 1 }}>{r}</Text></Row>)}
          {d.recommendations.map((r, i) => <Text key={`c${i}`} color={c.violet}>→ {r}</Text>)}
        </Card>
      ))}
    </>
  );

  return (
    <ScrollView contentContainerStyle={listStyle}>
      <HomeTiles owner={owner} counts={counts} onOpen={onOpen} />
      <DecisionList counts={counts} onOpen={onOpen} />
      <HealthCard run={health.data} />
      <Button title="Run AI CEO briefing now" variant="secondary" disabled={offline} onPress={() => act('request_ceo_briefing', {}, () => Alert.alert('Queued', 'The AI CEO will publish a new briefing shortly.'))} />
      <View style={{ minHeight: data ? undefined : 200 }}>
        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
          <View style={{ gap: 12 }}>{briefingBody}</View>
        </StateView>
      </View>
    </ScrollView>
  );
}

/** Ask before an action that's hard to undo (bans, approvals that move money or apply penalties). */
function confirmThen(title: string, message: string, label: string, run: () => void) {
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, style: 'destructive', onPress: run }]);
}

type Proposal = { id: number; agent: string; action_type: string; target_user_id: string | null; rationale: string; confidence: number | null; params: Record<string, unknown>; created_at: string };

function ProposalsSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('ai_actions').select('*').eq('status', 'proposed').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data as Proposal[];
  }, []);
  // Show who a proposal is about, not just a raw user id.
  const ids = [...new Set((data ?? []).map((p) => p.target_user_id).filter((x): x is string => !!x))];
  const { data: names } = useFocusedAsync(async () => {
    if (!ids.length) return {} as Record<string, string>;
    const { data: rows } = await supabase.from('profiles').select('id,user_number,display_name,username').in('id', ids);
    return Object.fromEntries((rows ?? []).map((r) => [r.id, `${displayName(r)} · ID ${r.user_number ?? '–'}`])) as Record<string, string>;
  }, [ids.join(',')]);
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No pending AI proposals' } })}>
      <ScrollView contentContainerStyle={listStyle}>
        {(data ?? []).map((p) => (
          <Card key={p.id}>
            <Text variant="caption" muted>{p.agent} AI · {new Date(p.created_at).toLocaleString()}{p.confidence != null ? ` · ${Math.round(p.confidence * 100)}% confident` : ''}</Text>
            <Text variant="h3">{p.action_type.replace(/_/g, ' ')}{p.params.hours ? ` (${String(p.params.hours)}h)` : ''}</Text>
            <Text variant="caption" muted>{p.target_user_id ? names?.[p.target_user_id] ?? `User ${p.target_user_id}` : 'No user'}</Text>
            <Text>{p.rationale}</Text>
            <Row>
              <Button title="Approve" size="sm" onPress={() => confirmThen('Approve AI proposal?', `${p.action_type.replace(/_/g, ' ')} for ${names?.[p.target_user_id ?? ''] ?? 'this user'} will be applied now.`, 'Approve', () => act('review_ai_action', { p_action_id: p.id, p_approve: true }, reload))} />
              <Button title="Reject" size="sm" variant="secondary" onPress={() => confirmThen('Reject AI proposal?', 'Nothing will be applied.', 'Reject', () => act('review_ai_action', { p_action_id: p.id, p_approve: false }, reload))} />
            </Row>
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

type RevenueReport = {
  days: number;
  kpis: {
    revenue_24h_pkr_minor: number; revenue_prior_24h_pkr_minor: number;
    coins_purchased_24h: number; gift_owner_share_coins_24h: number; new_hosts_7d: number;
  };
  revenue_by_day_pkr_minor: { day: string; amount_minor: number }[];
  revenue_by_source: { provider: string; via_reseller: boolean; currency: string; count: number; amount_minor: number }[];
  top_gifts: { name: string; icon: string; sent: number; coins_total: number }[];
};

const PROVIDER_LABEL: Record<string, string> = { stripe: 'Stripe (web)', google_play: 'Google Play', app_store: 'App Store' };

function MiniBarChart({ bars, color }: { bars: { label: string; value: number }[]; color: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <Row style={{ alignItems: 'flex-end', gap: 4, height: 120 }}>
      {bars.map((b, i) => (
        <View key={i} style={{ flex: 1, alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
          <View style={{ width: '100%', borderRadius: 4, minHeight: 2, height: Math.max(2, (b.value / max) * 92), backgroundColor: color }} />
          <Text variant="caption" muted style={{ fontSize: 9 }}>{b.label}</Text>
        </View>
      ))}
    </Row>
  );
}

/** Owner Reports & Analytics (owner, 24 Dec 2026 — "Build option B": tabbed Revenue/Users/Content/Hosts,
 * the chosen Figma option). Revenue tab reads admin_revenue_report(); Users reuses the Briefing's own
 * ai_reports KPIs rather than duplicating them; Content and Hosts read directly, same as other sections. */
function AnalyticsSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const [tab, setTab] = useState<'Revenue' | 'Users' | 'Content' | 'Hosts'>('Revenue');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [rev, briefing, hostCounts] = await Promise.all([
      rpc<RevenueReport>(supabase, 'admin_revenue_report', { p_days: 30 }),
      supabase.from('ai_reports').select('data').eq('kind', 'ceo_briefing').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      Promise.all([
        supabase.from('hosts').select('*', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('hosts').select('*', { count: 'exact', head: true }).eq('status', 'suspended'),
      ]),
    ]);
    if (briefing.error) throw briefing.error;
    return {
      rev,
      users: (briefing.data?.data as Briefing['data'] | undefined)?.kpis?.users ?? null,
      hostsActive: hostCounts[0].count ?? 0,
      hostsSuspended: hostCounts[1].count ?? 0,
    };
  }, []);

  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: () => false })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {(['Revenue', 'Users', 'Content', 'Hosts'] as const).map((t) => (
            <Chip key={t} label={t} selected={tab === t} onPress={() => setTab(t)} />
          ))}
        </Row>

        {tab === 'Revenue' && data && (
          <>
            <Row style={{ flexWrap: 'wrap', gap: 10 }}>
              <AdminCard style={{ flexGrow: 1, flexBasis: 160 }}>
                <Text variant="caption" muted>Revenue (24h, PKR)</Text>
                <Text variant="h2">{formatMoney(data.rev.kpis.revenue_24h_pkr_minor, 'pkr')}</Text>
                <Text variant="caption" muted>
                  {data.rev.kpis.revenue_prior_24h_pkr_minor > 0
                    ? `${(((data.rev.kpis.revenue_24h_pkr_minor - data.rev.kpis.revenue_prior_24h_pkr_minor) / data.rev.kpis.revenue_prior_24h_pkr_minor) * 100).toFixed(0)}% vs prior 24h`
                    : 'vs prior 24h: n/a'}
                </Text>
              </AdminCard>
              <AdminCard style={{ flexGrow: 1, flexBasis: 160 }}>
                <Text variant="caption" muted>Coins purchased (24h)</Text>
                <Text variant="h2">{data.rev.kpis.coins_purchased_24h.toLocaleString()}</Text>
              </AdminCard>
              <AdminCard style={{ flexGrow: 1, flexBasis: 160 }}>
                <Text variant="caption" muted>Gift revenue, owner share (24h)</Text>
                <Text variant="h2">{data.rev.kpis.gift_owner_share_coins_24h.toLocaleString()} coins</Text>
              </AdminCard>
            </Row>
            <AdminCard>
              <Text variant="label">Revenue, last {data.rev.days} days (PKR)</Text>
              <MiniBarChart color={c.violet} bars={data.rev.revenue_by_day_pkr_minor.map((d) => ({ label: new Date(d.day).getDate().toString(), value: d.amount_minor }))} />
            </AdminCard>
            <AdminCard style={{ gap: 0, padding: 0, overflow: 'hidden' }}>
              <Text variant="label" style={{ padding: 16, paddingBottom: 8 }}>Revenue by source</Text>
              {data.rev.revenue_by_source.length === 0 ? (
                <Text muted style={{ padding: 16, paddingTop: 0 }}>No paid payments in this window.</Text>
              ) : data.rev.revenue_by_source.map((s, i) => (
                <Row key={i} style={{ justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
                  <Text>{PROVIDER_LABEL[s.provider] ?? s.provider}{s.via_reseller ? ' · reseller' : ''}</Text>
                  <Text muted>{s.count} · {formatMoney(s.amount_minor, s.currency)}</Text>
                </Row>
              ))}
            </AdminCard>
          </>
        )}

        {tab === 'Users' && data && (
          data.users ? (
            <Row style={{ flexWrap: 'wrap', gap: 10 }}>
              <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>DAU</Text><Text variant="h2">{data.users.dau.toLocaleString()}</Text></AdminCard>
              <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>MAU</Text><Text variant="h2">{data.users.mau.toLocaleString()}</Text></AdminCard>
              <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>New (24h)</Text><Text variant="h2">{data.users.new_24h.toLocaleString()}</Text></AdminCard>
              <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>D7 retention</Text><Text variant="h2">{data.users.d7_retention_pct != null ? `${data.users.d7_retention_pct}%` : '—'}</Text></AdminCard>
            </Row>
          ) : (
            <AdminCard><Text muted>No briefing yet — the AI CEO hasn&apos;t produced one. User KPIs show up here once it has.</Text></AdminCard>
          )
        )}

        {tab === 'Content' && data && (
          <AdminCard style={{ gap: 0, padding: 0, overflow: 'hidden' }}>
            <Text variant="label" style={{ padding: 16, paddingBottom: 8 }}>Top gifts, last {data.rev.days} days</Text>
            {data.rev.top_gifts.length === 0 ? (
              <Text muted style={{ padding: 16, paddingTop: 0 }}>No gifts sent in this window.</Text>
            ) : data.rev.top_gifts.map((g, i) => (
              <Row key={i} style={{ justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
                <Text>{g.icon} {g.name}</Text>
                <Text muted>{g.sent} sent · {g.coins_total.toLocaleString()} coins</Text>
              </Row>
            ))}
          </AdminCard>
        )}

        {tab === 'Hosts' && data && (
          <Row style={{ flexWrap: 'wrap', gap: 10 }}>
            <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>New hosts (7d)</Text><Text variant="h2">{data.rev.kpis.new_hosts_7d}</Text></AdminCard>
            <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>Active hosts</Text><Text variant="h2">{data.hostsActive}</Text></AdminCard>
            <AdminCard style={{ flexGrow: 1, flexBasis: 150 }}><Text variant="caption" muted>Suspended hosts</Text><Text variant="h2">{data.hostsSuspended}</Text></AdminCard>
          </Row>
        )}
      </ScrollView>
    </StateView>
  );
}

type Report = {
  id: string; target_type: string; target_user_id: string | null; reason: string; status: string; created_at: string;
  ai_assessment: { summary: string; recommended_action: string; severity: number; confidence: number } | null;
  target: { display_name: string | null; username: string | null; user_number: number } | null;
};

function ReportsSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  // A ban takes the host's room offline in the database; close it in LiveKit too, so the banned
  // host's stream stops for everyone watching now.
  const closeLiveOf = async (userId: string) => {
    const { data: room } = await supabase.from('rooms').select('id').eq('host_id', userId).maybeSingle();
    if (room) void enforceInRoom(supabase, room.id, userId);
  };
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    // reports has two FKs to profiles (reporter_id, target_user_id) -- an unqualified embed is
    // ambiguous to PostgREST (PGRST201), so the constraint must be named explicitly.
    const { data, error } = await supabase.from('reports').select('*, target:profiles!reports_target_user_id_fkey(display_name,username,user_number)').in('status', ['open', 'reviewing']).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data as unknown as Report[];
  }, []);
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No open reports' } })}>
      <ScrollView contentContainerStyle={listStyle}>
        {(data ?? []).map((r) => (
          <Card key={r.id}>
            <Text variant="caption" muted>
              {r.target_type} · {r.target ? `${r.target.display_name ?? r.target.username} · ID ${r.target.user_number}` : `user ${r.target_user_id}`} · {new Date(r.created_at).toLocaleString()}
            </Text>
            <Text>{r.reason}</Text>
            {r.ai_assessment ? (
              <Text muted>AI: {r.ai_assessment.summary} (suggests {r.ai_assessment.recommended_action.replace(/_/g, ' ')}, severity {r.ai_assessment.severity})</Text>
            ) : (
              <Text variant="caption" muted>AI review pending…</Text>
            )}
            <Row style={{ flexWrap: 'wrap' }}>
              <Button title="Warn" size="sm" onPress={() => act('apply_moderation_action', { p_user: r.target_user_id, p_action: 'warning', p_reason: r.ai_assessment?.summary ?? r.reason, p_report: r.id }, reload)} />
              <Button title="Restrict 24h" size="sm" variant="secondary" onPress={() => confirmThen('Restrict for 24 hours?', 'They can watch but not chat, gift or go live for a day.', 'Restrict', () => act('apply_moderation_action', { p_user: r.target_user_id, p_action: 'temp_restriction', p_reason: r.ai_assessment?.summary ?? r.reason, p_hours: 24, p_report: r.id }, reload))} />
              <Button title="Ban 7d" size="sm" variant="danger" onPress={() => confirmThen('Ban for 7 days?', 'They are signed out of lives, chat and gifts for a week.', 'Ban', () => act('apply_moderation_action', { p_user: r.target_user_id, p_action: 'temp_ban', p_reason: r.ai_assessment?.summary ?? r.reason, p_hours: 168, p_report: r.id }, () => { if (r.target_user_id) void closeLiveOf(r.target_user_id); reload(); }))} />
              <Button title="Dismiss" size="sm" variant="ghost" onPress={() => act('dismiss_report', { p_report: r.id }, reload)} />
            </Row>
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

type HostApplication = {
  id: string; user_id: string; full_name: string; phone: string; cnic_last4: string; agency_code: string;
  id_status: string | null; face_status: string | null; face_score: number | null; cnic_match: boolean | null; name_match: boolean | null;
  age: number | null; reasons: string[]; didit_id_request: string | null; created_at: string;
};

const REASON_LABELS: Record<string, string> = {
  cnic_mismatch: 'CNIC number differs from card', name_mismatch: 'Name differs from card', id_needs_review: 'Didit: ID needs review',
  face_needs_review: 'Didit: face needs review', age_unknown: 'Age not read from card',
};

/** Applications Didit couldn't auto-approve. Photos are in the Didit console (Manual Checks), never here. */
function HostApplicationsSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  // host_applications RLS also gates reads on the Hosts permission (20261228180000), so an admin
  // without it sees zero rows here too -- same "No access" fix as item 4 (Withdrawals), different
  // section the same 28 Dec 2026 permission pass newly affected.
  const { data: perms, error: permsError, loading: permsLoading, reload: reloadPerms } = useFocusedAsync(() => rpc<string[]>(supabase, 'my_admin_permissions', {}), []);
  const hasAccess = permsLoading || permsError || (perms ?? []).includes('hosts');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('host_applications').select('*').eq('status', 'in_review').order('created_at').limit(100);
    if (error) throw error;
    return data as HostApplication[];
  }, []);
  if (!permsLoading && !permsError && !hasAccess) {
    return <StateView state={{ kind: 'disabled', title: 'No access', body: "You don't have the Hosts permission. Ask the owner to grant it in Admins & staff." }} />;
  }
  if (permsError) {
    return <StateView state={resolveState({ offline, loading: permsLoading, error: permsError, data: undefined, onRetry: reloadPerms })} />;
  }
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No applications to review', body: 'Clear cases are approved or declined automatically.' } })}>
      <ScrollView contentContainerStyle={listStyle}>
        {(data ?? []).map((a) => (
          <Card key={a.id}>
            <Text variant="h3">{a.full_name}</Text>
            <Text muted>+{a.phone.replace('+', '')} · CNIC •••{a.cnic_last4} · Agency {a.agency_code}{a.age != null ? ` · ${a.age} yrs` : ''}</Text>
            <Text variant="caption" muted>
              ID {a.id_status ?? '–'} · Face {a.face_status ?? '–'}{a.face_score != null ? ` (${a.face_score})` : ''} · {new Date(a.created_at).toLocaleString()}
            </Text>
            {a.reasons.map((r) => <Row key={r} gap={6}><Ionicons name="warning" size={13} color={c.warning} /><Text variant="bodySmall" color={c.warning}>{REASON_LABELS[r] ?? r}</Text></Row>)}
            {a.didit_id_request && <Text variant="caption" faint selectable>Didit request {a.didit_id_request}</Text>}
            <Row>
              <Button title="Approve" size="sm" onPress={() => confirmThen('Approve this host?', `${a.full_name} becomes a verified host and can go live.`, 'Approve', () => act('review_host_application', { p_id: a.id, p_approve: true }, reload))} />
              <Button title="Decline" size="sm" variant="secondary" onPress={() => confirmThen('Decline this application?', `${a.full_name} will be told verification was declined.`, 'Decline', () => act('review_host_application', { p_id: a.id, p_approve: false, p_note: 'Declined by owner' }, reload))} />
            </Row>
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

type AgencyRow = { id: string; name: string; code: string; status: string; manager_id: string | null; created_at: string; diamond_balance?: number; country?: string | null };

/** Countries for the agency owner tag (owner, 21 Nov 2026); the owner sets it, agency owners can't. */
const AGENCY_COUNTRIES = ['PK', 'IN', 'BD', 'NG'] as const;

type AgencyRequestRow = {
  id: string; name: string; whatsapp: string; city: string; created_at: string; user_id: string;
  display_name: string | null; user_number: number | null; verified: boolean; adult: boolean;
};
const AGENCY_TABS = ['Requests', 'Active', 'Suspended'] as const;

/**
 * Agencies (Figma "Agency · Admin"): review requests from users who want to run an agency, see active and
 * suspended agencies, top up balances, suspend or reactivate. The owner can still create one directly by user ID.
 */
function AgenciesSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const [tab, setTab] = useState<(typeof AGENCY_TABS)[number]>('Requests');
  const [name, setName] = useState('');
  const [manager, setManager] = useState('');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [list, balances, requests] = await Promise.all([
      supabase.from('agencies').select('*').order('created_at', { ascending: false }).limit(200),
      // The balance column isn't readable directly; owners read it through this RPC.
      supabase.rpc('agency_balance_list'),
      supabase.rpc('agency_requests_admin', { p_status: 'pending' }),
    ]);
    if (list.error) throw list.error;
    const byId = new Map(((balances.data ?? []) as { agency_id: string; diamond_balance: number }[]).map((b) => [b.agency_id, Number(b.diamond_balance)]));
    return {
      agencies: ((list.data ?? []) as AgencyRow[]).map((a) => ({ ...a, diamond_balance: byId.get(a.id) ?? 0 })),
      requests: (requests.data ?? []) as AgencyRequestRow[],
    };
  }, []);
  const canCreate = name.trim().length >= 2 && /^[1-9]\d{7}$/.test(manager);
  const agencies = data?.agencies ?? [];
  const requests = data?.requests ?? [];
  const shown = agencies.filter((a) => (tab === 'Suspended' ? a.status === 'suspended' : a.status === 'active'));
  const review = (r: AgencyRequestRow, approve: boolean) => Alert.alert(
    approve ? `Approve ${r.name}?` : `Reject ${r.name}?`,
    approve ? `${r.display_name ?? 'The applicant'} becomes the owner and gets a 4-digit code.` : 'They are told it was not approved and can apply again.',
    [{ text: 'Cancel', style: 'cancel' }, {
      text: approve ? 'Approve' : 'Reject', style: approve ? 'default' : 'destructive',
      onPress: () => void act('review_agency_request', { p_id: r.id, p_approve: approve, p_reason: null }, reload),
    }],
  );
  const setStatus = (a: AgencyRow, status: 'active' | 'suspended') => Alert.alert(
    status === 'suspended' ? `Suspend ${a.name}?` : `Reactivate ${a.name}?`,
    status === 'suspended' ? 'New hosts cannot join it while it is suspended.' : 'Hosts can join it again with its code.',
    [{ text: 'Cancel', style: 'cancel' }, { text: status === 'suspended' ? 'Suspend' : 'Reactivate', style: status === 'suspended' ? 'destructive' : 'default',
      onPress: () => void act('set_agency_status', { p_agency: a.id, p_status: status }, reload) }],
  );
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Row gap={8}>
          {([
            [agencies.filter((a) => a.status === 'active').length, 'Active', c.text],
            [requests.length, 'Requests', c.gold],
            [agencies.filter((a) => a.status === 'suspended').length, 'Suspended', c.danger],
          ] as const).map(([v, l, col]) => (
            <Card key={l} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10 }}>
              <Text variant="h2" color={col}>{v}</Text>
              <Text variant="caption" muted>{l}</Text>
            </Card>
          ))}
        </Row>
        <Row gap={8}>
          {AGENCY_TABS.map((t) => <Chip key={t} label={t === 'Requests' && requests.length ? `Requests · ${requests.length}` : t} selected={tab === t} onPress={() => setTab(t)} />)}
        </Row>

        {tab === 'Requests' && (requests.length === 0 ? (
          <Text muted style={{ textAlign: 'center' }}>No agency requests right now.</Text>
        ) : requests.map((r) => (
          <Card key={r.id} style={{ gap: 10 }}>
            <View style={{ gap: 2 }}>
              <Text variant="h3">{r.name}</Text>
              <Text variant="bodySmall" muted>{r.display_name ?? 'User'} · ID {r.user_number ?? '—'}</Text>
              <Text variant="caption" muted selectable>{r.city} · WhatsApp {r.whatsapp} · {new Date(r.created_at).toLocaleString()}</Text>
            </View>
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              <Text variant="caption" color={r.verified ? c.success : c.danger}>{r.verified ? 'Hosting verified' : 'Hosting not verified'}</Text>
              <Text variant="caption" color={r.adult ? c.success : c.danger}>{r.adult ? '18+ confirmed' : 'Age not confirmed'}</Text>
            </Row>
            <Row gap={10}>
              <Button title="Reject" variant="softDanger" style={{ flex: 1 }} disabled={offline} onPress={() => review(r, false)}
                icon={<Ionicons name="close" size={18} color={c.danger} />} />
              <Button title="Approve" style={{ flex: 1 }} disabled={offline} onPress={() => review(r, true)}
                icon={<Ionicons name="checkmark-circle-outline" size={18} color={c.primaryText} />} />
            </Row>
          </Card>
        )))}

        {tab === 'Active' && (
          <Card>
            <Text variant="h3">New agency</Text>
            <Input value={name} onChangeText={setName} placeholder="Agency name" maxLength={80} />
            <Input value={manager} onChangeText={(v) => setManager(v.replace(/\D/g, '').slice(0, 8))} placeholder="Manager's 8-digit user ID" keyboardType="number-pad" />
            <Button title="Create agency" disabled={!canCreate || offline}
              onPress={() => act('create_agency_by_user_number', { p_name: name.trim(), p_user_number: Number(manager) }, () => { setName(''); setManager(''); void reload(); })} />
            <Text variant="caption" muted>The manager becomes the Agency owner (one agency each) and gets a permanent 4-digit code, shown in their Agency portal. Codes never change.</Text>
          </Card>
        )}
        {tab !== 'Requests' && shown.length === 0 && <Text muted style={{ textAlign: 'center' }}>{tab === 'Suspended' ? 'No suspended agencies.' : 'No agencies yet.'}</Text>}
        {tab !== 'Requests' && shown.map((a) => (
          <Card key={a.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="h3" style={{ flexShrink: 1 }}>{a.name}</Text>
              <Text variant="h3" color={c.gold} selectable style={{ letterSpacing: 4 }}>{a.code}</Text>
            </Row>
            <Text variant="caption" muted>{a.status} · since {new Date(a.created_at).toLocaleDateString()}</Text>
            {/* Country for the owner tag ("PK Owner"); select('*') so this still loads before the column exists. */}
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              <Text variant="caption" muted>Owner tag</Text>
              {AGENCY_COUNTRIES.map((cc) => (
                <Chip key={cc} label={cc} selected={a.country === cc}
                  onPress={offline ? undefined : () => void act('admin_set_agency_country', { p_agency: a.id, p_country: a.country === cc ? null : cc }, reload)} />
              ))}
            </Row>
            <Text variant="label">Balance: {(a.diamond_balance ?? 0).toLocaleString()} {U.spend}</Text>
            {a.status === 'active' && <TopUpForm name={a.name} current={a.diamond_balance ?? 0} rpcName="add_agency_balance" args={{ p_agency: a.id }} onDone={reload} />}
            {a.status === 'active' ? (
              <Button title="Suspend agency" variant="softDanger" size="sm" disabled={offline} onPress={() => setStatus(a, 'suspended')}
                icon={<Ionicons name="ban-outline" size={16} color={c.danger} />} />
            ) : (
              <Button title="Reactivate" variant="secondary" size="sm" disabled={offline} onPress={() => setStatus(a, 'active')}
                icon={<Ionicons name="refresh-outline" size={16} color={c.text} />} />
            )}
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

type Withdrawal = {
  id: string; host_id: string; coins: number; amount_minor: number; currency: string; payout_method: { type: string; account?: string };
  status: string; auto: boolean; payout_attempts: number; payout_error: string | null; created_at: string;
  host: { display_name: string | null; username: string | null; user_number: number } | null;
};

/** Records a payout the owner sent by hand (the reference is required). */
function MarkPaidRow({ id, placeholder, refs, setRefs, onPaid }: {
  id: string; placeholder: string; refs: Record<string, string>;
  setRefs: (f: (r: Record<string, string>) => Record<string, string>) => void; onPaid: () => void;
}) {
  const act = useAct();
  const ref = (refs[id] ?? '').trim();
  return (
    <Row>
      <View style={{ flex: 1 }}>
        <Input placeholder={placeholder} value={refs[id] ?? ''} onChangeText={(t) => setRefs((r) => ({ ...r, [id]: t }))} />
      </View>
      <Button title="Mark paid" size="sm" disabled={!ref} onPress={() => act('mark_withdrawal_paid', { p_withdrawal_id: id, p_payout_ref: ref }, onPaid)} />
    </Row>
  );
}

type RefundRow = {
  id: string; reason: string; created_at: string; user_id: string; display_name: string | null; user_number: number | null;
  provider: string; coins: number; amount_minor: number; currency: string; payment_status: string; paid_at: string | null;
  coins_now: number | null; past_refunds: number;
};

/**
 * Refund requests (Settings → Wallet → Request refund). Approving a card payment sends the money back
 * through Stripe first (refund-send), then takes the coins back; store purchases are refunded in the
 * store and approved here (review_refund). Denying uses review_refund.
 */
function RefundsSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const { isOwner } = useProfile();
  const offline = useOffline();
  const act = useAct();
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<RefundRow[]>(supabase, 'refund_requests_admin', { p_status: 'requested' }), []);
  const card = (r: RefundRow) => r.provider === 'stripe';
  const sendRefund = async (r: RefundRow) => {
    try {
      await invokeFn(supabase, 'refund-send', { request_id: r.id });
      Alert.alert('Refund sent', `${formatMoney(r.amount_minor, r.currency)} is on its way back to the buyer's card, and the ${U.spend} were taken back.`);
    } catch (e) {
      Alert.alert('Refund not sent', friendlyError(e));
    }
    reload();
  };
  const decide = (r: RefundRow, approve: boolean) => Alert.alert(
    approve ? 'Approve refund?' : 'Deny refund?',
    approve
      ? card(r)
        ? `${formatMoney(r.amount_minor, r.currency)} goes back to the buyer's card through Stripe, then ${r.coins.toLocaleString()} ${U.spend} are taken back from ${r.display_name ?? 'the buyer'}.`
        : `${r.coins.toLocaleString()} ${U.spend} are taken back from ${r.display_name ?? 'the buyer'}. Refund the money in the ${r.provider === 'google_play' ? 'Google Play Console' : r.provider === 'app_store' ? 'App Store' : r.provider} too.`
      : 'The buyer is told the refund was denied.',
    [{ text: 'Cancel', style: 'cancel' }, { text: approve ? 'Approve' : 'Deny', style: approve ? 'default' : 'destructive',
      onPress: () => void (approve && card(r) ? sendRefund(r) : act('review_refund', { p_request_id: r.id, p_approve: approve }, reload)) }],
  );
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No refund requests', body: 'Requests from buyers show up here.' } })}>
      <ScrollView contentContainerStyle={listStyle}>
        {(data ?? []).map((r) => (
          <Card key={r.id} style={{ gap: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="h3" style={{ flexShrink: 1 }}>{formatMoney(r.amount_minor, r.currency)}</Text>
              <Text variant="label" color={c.gold}>{r.coins.toLocaleString()} {U.spend}</Text>
            </Row>
            <Text variant="bodySmall" muted>{r.display_name ?? 'User'} · ID {r.user_number ?? '—'} · {r.provider} · paid {r.paid_at ? new Date(r.paid_at).toLocaleDateString() : '—'}</Text>
            <Text>“{r.reason}”</Text>
            <Text variant="caption" color={(r.coins_now ?? 0) < r.coins ? c.warning : c.textMuted}>
              Balance now {(r.coins_now ?? 0).toLocaleString()} {U.spend}{(r.coins_now ?? 0) < r.coins ? ' · already spent some' : ''} · past refunds {r.past_refunds}
            </Text>
            <Row gap={10}>
              <Button title="Deny" variant="softDanger" style={{ flex: 1 }} disabled={offline} onPress={() => decide(r, false)}
                icon={<Ionicons name="close" size={18} color={c.danger} />} />
              <Button title="Approve" style={{ flex: 1 }} disabled={offline || !isOwner} onPress={() => decide(r, true)}
                icon={<Ionicons name="checkmark-circle-outline" size={18} color={c.primaryText} />} />
            </Row>
            {!isOwner && <Text variant="caption" muted>Only the owner can approve a refund (it sends money back).</Text>}
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

type TicketRow = {
  id: string; subject: string; body: string; category: string | null; status: string; ai_reply: string | null; created_at: string;
  profile: { display_name: string | null; username: string | null; user_number: number | null } | null;
};
const TICKET_TABS = ['Open', 'Answered', 'Closed'] as const;

/** Support inbox: read tickets, reply (the user gets a notification) or close. AI replies show as drafts already sent. */
function SupportSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const [tab, setTab] = useState<(typeof TICKET_TABS)[number]>('Open');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const statuses = tab === 'Open' ? ['open', 'escalated'] : tab === 'Answered' ? ['answered'] : ['closed'];
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('support_tickets')
      .select('id,subject,body,category,status,ai_reply,created_at,profile:profiles(display_name,username,user_number)')
      .in('status', statuses).order('created_at', { ascending: tab !== 'Open' ? false : true }).limit(100);
    if (error) throw error;
    return (data ?? []) as unknown as TicketRow[];
  }, [tab]);
  const send = (t: TicketRow, close: boolean) => {
    const reply = (replies[t.id] ?? '').trim();
    void act('answer_support_ticket', { p_id: t.id, p_reply: reply || null, p_close: close }, () => { setReplies((r) => ({ ...r, [t.id]: '' })); reload(); });
  };
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
      <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
        <Row gap={8}>
          {TICKET_TABS.map((t) => <Chip key={t} label={t} selected={tab === t} onPress={() => setTab(t)} />)}
        </Row>
        {(data ?? []).length === 0 && <Text muted style={{ textAlign: 'center' }}>No {tab.toLowerCase()} tickets.</Text>}
        {(data ?? []).map((t) => (
          <Card key={t.id} style={{ gap: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="h3" style={{ flexShrink: 1 }}>{t.subject}</Text>
              {t.status === 'escalated' && <Text variant="caption" color={c.warning}>Escalated</Text>}
            </Row>
            <Text variant="caption" muted>
              {t.profile?.display_name ?? t.profile?.username ?? 'User'} · ID {t.profile?.user_number ?? '—'}{t.category ? ` · ${t.category}` : ''} · {new Date(t.created_at).toLocaleString()}
            </Text>
            <Text selectable>{t.body}</Text>
            {!!t.ai_reply && (
              <View style={{ padding: 10, borderRadius: 12, backgroundColor: c.violetSurface, gap: 2 }}>
                <Text variant="caption" muted>Reply sent</Text>
                <Text variant="bodySmall">{t.ai_reply}</Text>
              </View>
            )}
            {t.status !== 'closed' && (
              <>
                <Input value={replies[t.id] ?? ''} onChangeText={(v) => setReplies((r) => ({ ...r, [t.id]: v }))} placeholder="Write a reply…" multiline maxLength={4000} />
                <Row gap={10}>
                  <Button title="Close" variant="secondary" size="sm" style={{ flex: 1 }} disabled={offline} onPress={() => send(t, true)} />
                  <Button title="Send reply" size="sm" style={{ flex: 1 }} disabled={offline || !(replies[t.id] ?? '').trim()} onPress={() => send(t, false)}
                    icon={<Ionicons name="send" size={14} color={c.primaryText} />} />
                </Row>
              </>
            )}
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

function WithdrawalsSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [refs, setRefs] = useState<Record<string, string>>({});
  // The Withdrawals permission gates the RLS policy this screen reads through, so a staff admin
  // without it just sees zero rows -- indistinguishable from "none to review right now" (owner's
  // bug list, 28 Dec 2026, item 4). Check it separately so the empty state tells the truth.
  const { data: perms, error: permsError, loading: permsLoading, reload: reloadPerms } = useFocusedAsync(() => rpc<string[]>(supabase, 'my_admin_permissions', {}), []);
  // Only a successful check that's actually missing the permission counts as "no access" -- a
  // failed or offline check must fall through to the normal error/offline state below, not claim
  // the admin (owner included) lacks a permission the server was simply unreachable to confirm.
  const hasAccess = permsLoading || permsError || (perms ?? []).includes('withdrawals');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    // The live withdrawals.host_id FK points straight at profiles (not hosts, despite the repo's
    // migration text) and withdrawals also has a second FK to profiles (reviewed_by), so the
    // constraint must be named explicitly or PostgREST rejects the embed as ambiguous.
    const { data, error } = await supabase.from('withdrawals').select('*, host:profiles!withdrawals_host_id_fkey(display_name,username,user_number)').in('status', ['requested', 'approved', 'sending']).order('created_at').limit(100);
    if (error) throw error;
    return data as unknown as Withdrawal[];
  }, []);
  if (!permsLoading && !permsError && !hasAccess) {
    return <StateView state={{ kind: 'disabled', title: 'No access', body: "You don't have the Withdrawals permission. Ask the owner to grant it in Admins & staff." }} />;
  }
  if (permsError) {
    return <StateView state={resolveState({ offline, loading: permsLoading, error: permsError, data: undefined, onRetry: reloadPerms })} />;
  }
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No withdrawals to review' } })}>
      <ScrollView contentContainerStyle={listStyle}>
        {(data ?? []).map((w) => (
          <Card key={w.id}>
            <Text variant="h3">{formatMoney(w.amount_minor, w.currency)} · {w.coins.toLocaleString()} coins</Text>
            <Text muted>
              Host {w.host ? `${w.host.display_name ?? w.host.username} · ID ${w.host.user_number}` : w.host_id} · {w.payout_method.type} {w.payout_method.account ?? ''} · {w.auto ? 'automatic · ' : ''}{w.status}
            </Text>
            {w.payout_error && <Text variant="caption" muted>Payout failed: {w.payout_error}</Text>}
            {w.status === 'sending' || w.auto ? (
              <Text variant="caption" muted>Being sent automatically.</Text>
            ) : w.payout_error ? (
              <>
              <Row>
                <Button title="Retry payout" size="sm" onPress={() => act('retry_payout', { p_withdrawal_id: w.id }, reload)} />
                {/* After unanswered tries the provider may still pay it: only a retry (same id) is safe. */}
                {w.payout_attempts === 0 && (
                  <Button title="Reject" size="sm" variant="secondary" onPress={() => confirmThen('Reject withdrawal?', `The ${U.earn} go back to the host's balance.`, 'Reject', () => act('review_withdrawal', { p_withdrawal_id: w.id, p_approve: false, p_note: 'Payout account refused' }, reload))} />
                )}
              </Row>
              {w.payout_attempts === 0 && <MarkPaidRow id={w.id} placeholder="Paid another way? Payout reference" refs={refs} setRefs={setRefs} onPaid={reload} />}
              </>
            ) : w.status === 'requested' ? (
              <Row>
                <Button title="Approve" size="sm" onPress={() => confirmThen('Approve withdrawal?', `${formatMoney(w.amount_minor, w.currency)} to ${w.payout_method.type} ${w.payout_method.account ?? ''}. Send the payout, then mark it paid.`, 'Approve', () => act('review_withdrawal', { p_withdrawal_id: w.id, p_approve: true }, reload))} />
                <Button title="Reject" size="sm" variant="secondary" onPress={() => confirmThen('Reject withdrawal?', `The ${U.earn} go back to the host's balance.`, 'Reject', () => act('review_withdrawal', { p_withdrawal_id: w.id, p_approve: false, p_note: 'Rejected by owner' }, reload))} />
              </Row>
            ) : (
              <MarkPaidRow id={w.id} placeholder="Payout reference" refs={refs} setRefs={setRefs} onPaid={reload} />
            )}
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

function SettingsSection() {
  const { c } = useTheme();
  const { isOwner } = useProfile();
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [rate, setRate] = useState('');
  const [minCoins, setMinCoins] = useState('');
  const [beanValue, setBeanValue] = useState('');
  const [agencyRate, setAgencyRate] = useState('');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('platform_settings').select('key,value');
    if (error) throw error;
    return Object.fromEntries((data ?? []).map((r) => [r.key, r.value])) as Record<string, Record<string, number | null>>;
  }, []);
  const w = data?.withdrawal;
  const rateNum = Number(rate);
  const valueNum = Number(beanValue);
  const paidRate = rate ? rateNum : Number(w?.pkr_per_coin ?? 0);
  const agencyNum = agencyRate ? Number(agencyRate) : Number(w?.agency_pkr_per_coin ?? 0);
  const valueNow = beanValue ? valueNum : Number(w?.value_pkr_per_coin ?? w?.pkr_per_coin ?? 0);
  const settingError = rate && (!Number.isFinite(rateNum) || rateNum <= 0 || rateNum > 1000) ? `PKR per ${U.earnOne} must be a number above 0`
    : beanValue && (!Number.isFinite(valueNum) || valueNum < paidRate || valueNum > 1000) ? `${U.EarnOne} value must be at least what the host gets (Rs ${paidRate})`
    : agencyRate && (!Number.isFinite(agencyNum) || agencyNum < 0) ? `Agency share must be 0 or more`
    : (rate || beanValue || agencyRate) && paidRate + agencyNum > valueNow ? `Host + agency (Rs ${paidRate + agencyNum}) can't be more than the ${U.earnOne} value (Rs ${valueNow})`
    : minCoins && Number(minCoins) < 1 ? `Minimum ${U.earn} must be at least 1` : null;

  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Card>
          <Text variant="h3">Withdrawal rate ({U.earnOne} → PKR)</Text>
          <Text muted>
            What a {U.earnOne} is worth and what the host is paid for it; the difference is the withdrawal fee. Withdrawals stay disabled until the host rate is set.
            Current: worth Rs {w?.value_pkr_per_coin ?? w?.pkr_per_coin ?? 'not set'} · host gets Rs {w?.pkr_per_coin ?? 'not set'} · host&apos;s agency gets Rs {w?.agency_pkr_per_coin ?? 0} · min {w?.min_coins ?? '–'} {U.earn}
          </Text>
          {!isOwner && <Text variant="caption" color={c.warning}>Only the owner can change the withdrawal rate.</Text>}
          <Input editable={isOwner} label={`${U.EarnOne} value before fee (PKR)`} value={beanValue} onChangeText={setBeanValue} keyboardType="decimal-pad" placeholder={String(w?.value_pkr_per_coin ?? w?.pkr_per_coin ?? '0.03')} />
          <Input editable={isOwner} label={`Host gets PKR per ${U.earnOne} (after fee)`} value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder={String(w?.pkr_per_coin ?? '0.025')} />
          <Input editable={isOwner} label={`Host's agency gets PKR per ${U.earnOne}`} value={agencyRate} onChangeText={setAgencyRate} keyboardType="decimal-pad" placeholder={String(w?.agency_pkr_per_coin ?? '0.001')} />
          <Text variant="caption" muted>
            Per 100,000 {U.earn}: host Rs {pkr0(paidRate * 100000)} · agency Rs {pkr0(agencyNum * 100000)} · you keep Rs {pkr0((valueNow - paidRate - agencyNum) * 100000)} (Rs {pkr0((valueNow - paidRate) * 100000)} when the host has no agency). The agency and your shares reach Earnings as {U.earn} when the host is paid.
          </Text>
          <Input editable={isOwner} label={`Minimum ${U.earn}`} value={minCoins} onChangeText={(t) => setMinCoins(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={String(w?.min_coins ?? 1000)} />
          {settingError && <Text variant="caption" color={c.danger}>{settingError}</Text>}
          <Button
            title="Save"
            disabled={!isOwner || (!rate && !minCoins && !beanValue && !agencyRate) || !!settingError}
            onPress={() =>
              act('set_platform_setting', {
                p_key: 'withdrawal',
                // The setting is replaced whole, so keep its other keys (e.g. hold_days).
                p_value: { ...(w ?? {}), pkr_per_coin: rate ? Number(rate) : w?.pkr_per_coin ?? null, value_pkr_per_coin: beanValue ? Number(beanValue) : w?.value_pkr_per_coin ?? null, agency_pkr_per_coin: agencyRate ? Number(agencyRate) : w?.agency_pkr_per_coin ?? 0, min_coins: minCoins ? Number(minCoins) : w?.min_coins ?? 1000 },
              }, () => { setRate(''); setMinCoins(''); setBeanValue(''); setAgencyRate(''); reload(); })
            }
          />
        </Card>
        <AutoPayoutsCard value={data?.payouts as unknown as AutoPayouts | undefined} onSaved={reload} />
        <VipPricesCard value={data?.vip_plans as unknown as VipPlans | undefined} onSaved={reload} />
        <Card>
          <Text variant="h3">Splits</Text>
          <Text muted>Gift split: {JSON.stringify(data?.gift_split)}</Text>
          <Text muted>Purchase split (bps): {JSON.stringify(data?.purchase_split)}</Text>
        </Card>
      </ScrollView>
    </StateView>
  );
}

type ResellerRow = { user_number: number; display_name: string; whatsapp: string; note: string | null; discount_pct: number; active: boolean; stock?: number };

/** Official resellers users contact to pay with JazzCash / Easypaisa (listed in the Wallet, outside store builds). */
function ResellersSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [id, setId] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [discount, setDiscount] = useState('30');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [list, stock] = await Promise.all([supabase.rpc('list_resellers'), supabase.rpc('reseller_stock_list')]);
    if (list.error) throw list.error;
    const stockBy = new Map(((stock.data ?? []) as { user_number: number; stock: number }[]).map((r) => [Number(r.user_number), Number(r.stock)]));
    return ((list.data ?? []) as ResellerRow[]).map((r) => ({ ...r, stock: stockBy.get(Number(r.user_number)) ?? 0 }));
  }, []);
  const pct = Number(discount);
  const canSave = /^[1-9]\d{7}$/.test(id) && phone.replace(/\D/g, '').length >= 10 && Number.isInteger(pct) && pct >= 1 && pct <= 90;
  const save = (r: { user_number: number; whatsapp: string; note: string | null; discount_pct: number }, active: boolean, done?: () => void) =>
    act('set_reseller', { p_user_number: r.user_number, p_whatsapp: r.whatsapp, p_note: r.note, p_discount_pct: r.discount_pct, p_active: active }, () => { done?.(); void reload(); });
  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Card>
          <Text variant="h3">Add or update a reseller</Text>
          <Input value={id} onChangeText={(v) => setId(v.replace(/\D/g, '').slice(0, 8))} placeholder="Reseller's 8-digit user ID" keyboardType="number-pad" />
          <Input value={phone} onChangeText={setPhone} placeholder="WhatsApp number (0300 1234567)" keyboardType="phone-pad" />
          <Input value={note} onChangeText={setNote} placeholder="Note, e.g. Lahore · 9am to midnight" maxLength={80} />
          <Input label="Discount (%)" value={discount} onChangeText={(v) => setDiscount(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
          <Button title="Save reseller" disabled={!canSave || offline}
            onPress={() => save({ user_number: Number(id), whatsapp: phone, note: note.trim() || null, discount_pct: pct }, true, () => { setId(''); setPhone(''); setNote(''); setDiscount('30'); })} />
          <Text variant="caption" muted>Users see active resellers in the Wallet (website and downloadable app; hidden in Google Play and App Store builds) and message them on WhatsApp. Resellers buy {U.spend} stock from you (Add stock below) and send it to buyers&apos; IDs from their Reseller center.</Text>
        </Card>
        {(data ?? []).length === 0 && <Text muted style={{ textAlign: 'center' }}>No resellers yet.</Text>}
        {(data ?? []).map((r) => (
          <Card key={r.user_number}>
            <Text variant="h3">{r.display_name} · {r.discount_pct}% off{r.active ? '' : ' · hidden'}</Text>
            <Text muted>ID {r.user_number} · WhatsApp +{r.whatsapp}{r.note ? ` · ${r.note}` : ''}</Text>
            <Text variant="label">Stock: {(r.stock ?? 0).toLocaleString()} {U.spend}</Text>
            <TopUpForm name={r.display_name} current={r.stock ?? 0} rpcName="add_reseller_stock" args={{ p_user_number: r.user_number }} onDone={reload} />
            <Row>
              <Button title={r.active ? 'Hide' : 'Show'} size="sm" variant="secondary" onPress={() => save(r, !r.active)} />
              <Button title="Remove" size="sm" variant="secondary"
                onPress={() => confirmThen('Remove reseller?', `${r.display_name} will no longer be listed.`, 'Remove', () => act('remove_reseller', { p_user_number: r.user_number }, reload))} />
            </Row>
          </Card>
        ))}
      </ScrollView>
    </StateView>
  );
}

/**
 * Sells diamonds to a reseller or an agency at the wholesale price. Enter the rupees they paid so the
 * log shows it; a negative amount takes diamonds back (never below zero).
 */
function TopUpForm({ name, current, rpcName, args, onDone }: {
  name: string; current: number; rpcName: 'add_reseller_stock' | 'add_agency_balance'; args: Record<string, unknown>; onDone: () => void;
}) {
  const { isOwner } = useProfile();
  const act = useAct();
  const offline = useOffline();
  const [amount, setAmount] = useState('');
  const [pkr, setPkr] = useState('');
  const n = Number(amount);
  const ok = /^-?\d{1,10}$/.test(amount) && n !== 0 && (n > 0 || -n <= current) && (!pkr || Number(pkr) >= 0);
  if (!isOwner) return <Text variant="caption" muted>Only the owner can add or take back {U.spend} here.</Text>;
  return (
    <View style={{ gap: 8 }}>
      <Row gap={8}>
        <View style={{ flex: 1 }}><Input label={`Add ${U.spend}`} value={amount} onChangeText={(t) => setAmount(t.replace(/[^\d-]/g, '').slice(0, 11))} keyboardType="numbers-and-punctuation" placeholder="100000" /></View>
        <View style={{ flex: 1 }}><Input label="Rupees received" value={pkr} onChangeText={(t) => setPkr(t.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder="3000" /></View>
      </Row>
      <Button title={n < 0 ? 'Take back' : 'Add'} size="sm" disabled={!ok || offline}
        onPress={() => confirmThen(n < 0 ? 'Take back diamonds?' : 'Add diamonds?', `${Math.abs(n).toLocaleString()} ${U.spend} ${n < 0 ? 'from' : 'to'} ${name}${pkr ? ` for Rs ${Number(pkr).toLocaleString()}` : ''}.`, 'Confirm',
          () => act(rpcName, { ...args, p_diamonds: n, p_pkr_received: pkr ? Number(pkr) : null, p_note: null }, () => { setAmount(''); setPkr(''); onDone(); }))} />
    </View>
  );
}

/** Rupees with no decimals, for the split preview. */
function pkr0(n: number) {
  return Math.round(n).toLocaleString();
}

type VipPlans = { currency: string; vip: number | null; super: number | null; diamond: number | null };

/** Monthly VIP prices (Stripe subscription). Empty = not on sale ("coming soon" in the app). */
function VipPricesCard({ value, onSaved }: { value: VipPlans | undefined; onSaved: () => void }) {
  const act = useAct();
  const [edit, setEdit] = useState<Partial<Record<'vip' | 'super' | 'diamond', string>>>({});
  if (!value) return null;
  const tiers = [['vip', 'VIP'], ['super', 'Super VIP'], ['diamond', 'Diamond VIP']] as const;
  const shown = (k: 'vip' | 'super' | 'diamond') => (value[k] ? String(value[k]! / 100) : '');
  const next = Object.fromEntries(tiers.map(([k]) => {
    const raw = edit[k] ?? shown(k);
    return [k, raw ? Math.round(Number(raw) * 100) : null];
  })) as Record<'vip' | 'super' | 'diamond', number | null>;
  const bad = tiers.some(([k]) => next[k] !== null && (!Number.isFinite(next[k]!) || next[k]! <= 0));
  return (
    <Card>
      <Text variant="h3">VIP membership prices</Text>
      <Text muted>Monthly, in Rs, charged by Stripe. Leave a tier empty to keep it as coming soon. Only put VIP on sale once its perks are live in the app.</Text>
      {tiers.map(([k, label]) => (
        <Input key={k} label={`${label} (Rs / month)`} value={edit[k] ?? shown(k)} onChangeText={(t) => setEdit((e) => ({ ...e, [k]: t.replace(/[^0-9]/g, '') }))}
          keyboardType="number-pad" placeholder="Not on sale" />
      ))}
      <Button title="Save VIP prices" disabled={bad || Object.keys(edit).length === 0}
        onPress={() => act('set_platform_setting', { p_key: 'vip_plans', p_value: { ...value, ...next } }, () => { setEdit({}); onSaved(); })} />
    </Card>
  );
}

type AutoPayouts = { auto: boolean; provider: string | null; max_auto_pkr: number; daily_auto_pkr: number; max_attempts: number };

/** Hosts cash out with no review when the payout is small and goes to an account paid once before. */
function AutoPayoutsCard({ value, onSaved }: { value: AutoPayouts | undefined; onSaved: () => void }) {
  const { c } = useTheme();
  const { isOwner } = useProfile();
  const act = useAct();
  const [provider, setProvider] = useState('');
  const [max, setMax] = useState('');
  const [daily, setDaily] = useState('');
  if (!value) return null;
  const maxNum = max ? Number(max) : value.max_auto_pkr;
  const dailyNum = daily ? Number(daily) : value.daily_auto_pkr;
  const providerName = (provider || value.provider || '').trim().toLowerCase();
  const err = !Number.isFinite(maxNum) || maxNum < 0 || !Number.isFinite(dailyNum) || dailyNum < maxNum ? 'The daily limit must be at least the per-payout limit' : null;
  const save = (auto: boolean) =>
    act('set_platform_setting', {
      p_key: 'payouts',
      p_value: { ...value, auto, provider: providerName || null, max_auto_pkr: maxNum, daily_auto_pkr: dailyNum },
    }, () => { setProvider(''); setMax(''); setDaily(''); onSaved(); });
  return (
    <Card>
      <Text variant="h3">Automatic payouts</Text>
      <Text muted>
        {value.auto ? 'On' : 'Off'}{value.provider ? ` · ${value.provider}` : ' · no payout provider connected'}. Withdrawals up to Rs {value.max_auto_pkr.toLocaleString()}
        {' '}(Rs {value.daily_auto_pkr.toLocaleString()} a day per host) to an account that was paid before are sent with no review.
        New accounts, hosts under review and frozen wallets always wait for you.
      </Text>
      {!isOwner && <Text variant="caption" color={c.warning}>Only the owner can change automatic payouts.</Text>}
      <Input editable={isOwner} label="Payout provider" value={provider} onChangeText={setProvider} autoCapitalize="none" placeholder={value.provider ?? 'name set as PAYOUT_PROVIDER'} />
      <Input editable={isOwner} label="Up to (Rs per payout)" value={max} onChangeText={(t) => setMax(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={String(value.max_auto_pkr)} />
      <Input editable={isOwner} label="Daily limit per host (Rs)" value={daily} onChangeText={(t) => setDaily(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={String(value.daily_auto_pkr)} />
      {err && <Text variant="caption" color={c.danger}>{err}</Text>}
      <Row>
        {value.auto
          ? <Button title="Turn off" variant="secondary" disabled={!isOwner} onPress={() => save(false)} />
          : <Button title="Turn on" disabled={!isOwner || !providerName || !!err} onPress={() => confirmThen('Turn on automatic payouts?', `Hosts will be paid up to Rs ${maxNum.toLocaleString()} without your review.`, 'Turn on', () => save(true))} />}
        <Button title="Save limits" variant="secondary" disabled={!isOwner || (!max && !daily && !provider) || !!err} onPress={() => save(value.auto)} />
      </Row>
    </Card>
  );
}

const DAY = 24 * 3600 * 1000;

/** Engagement events: gifting races and PK battle leagues, global or per region. */
function EventsSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<AppEvent['kind']>('gifting');
  const [region, setRegion] = useState<string | null>(null);
  const [startIn, setStartIn] = useState(0);
  const [days, setDays] = useState(3);
  const [hostReward, setHostReward] = useState('');
  const [gifterReward, setGifterReward] = useState('');

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [events, regions] = await Promise.all([
      supabase.from('events').select(EVENT_SELECT).order('starts_at', { ascending: false }).limit(100),
      supabase.from('regions').select('code,name,active').eq('active', true).order('sort'),
    ]);
    if (events.error) throw events.error;
    return { events: (events.data ?? []) as AppEvent[], regions: (regions.data ?? []) as { code: string; name: string }[] };
  }, []);

  const save = (publish: boolean) => {
    const starts = new Date(Date.now() + startIn * DAY);
    const rewards: EventReward[] = [];
    if (hostReward.trim()) rewards.push({ role: 'host', rank_from: 1, rank_to: 1, reward: hostReward.trim() });
    if (gifterReward.trim() && kind === 'gifting') rewards.push({ role: 'gifter', rank_from: 1, rank_to: 3, reward: gifterReward.trim() });
    void act('upsert_event', {
      p_id: null, p_title: title.trim(), p_description: description.trim() || null, p_kind: kind, p_region: region,
      p_starts_at: starts.toISOString(), p_ends_at: new Date(starts.getTime() + days * DAY).toISOString(),
      p_gift_ids: null, p_rewards: rewards, p_publish: publish,
    }, () => { setTitle(''); setDescription(''); setHostReward(''); setGifterReward(''); void reload(); });
  };

  return (
    <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
      <ScrollView contentContainerStyle={listStyle}>
        <Card>
          <Text variant="h3">New event</Text>
          <Input value={title} onChangeText={setTitle} placeholder="Title, e.g. Eid Gifting Race" maxLength={80} />
          <Input value={description} onChangeText={setDescription} placeholder="Description (optional)" maxLength={1000} multiline />
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            <Chip label="Gifting race" selected={kind === 'gifting'} onPress={() => setKind('gifting')} />
            <Chip label="PK battle league" selected={kind === 'pk_battle'} onPress={() => setKind('pk_battle')} />
          </Row>
          <Text variant="caption" muted>Region</Text>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            <Chip label="Worldwide" selected={region === null} onPress={() => setRegion(null)} />
            {data?.regions.map((r) => <Chip key={r.code} label={r.name} selected={region === r.code} onPress={() => setRegion(r.code)} />)}
          </Row>
          <Text variant="caption" muted>Starts</Text>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {[0, 1, 7].map((d) => <Chip key={d} label={d === 0 ? 'Now' : `In ${d} day${d > 1 ? 's' : ''}`} selected={startIn === d} onPress={() => setStartIn(d)} />)}
          </Row>
          <Text variant="caption" muted>Runs for</Text>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {[1, 3, 7, 14, 30].map((d) => <Chip key={d} label={`${d} day${d > 1 ? 's' : ''}`} selected={days === d} onPress={() => setDays(d)} />)}
          </Row>
          <Input value={hostReward} onChangeText={setHostReward} placeholder="Reward for the #1 host (optional)" maxLength={120} />
          {kind === 'gifting' && <Input value={gifterReward} onChangeText={setGifterReward} placeholder="Reward for the top 3 gifters (optional)" maxLength={120} />}
          <Row gap={8}>
            <Button title="Publish" disabled={title.trim().length < 3 || offline} onPress={() => save(true)} style={{ flex: 1 }} />
            <Button title="Save draft" variant="secondary" disabled={title.trim().length < 3 || offline} onPress={() => save(false)} style={{ flex: 1 }} />
          </Row>
          <Text variant="caption" muted>Scores count automatically from gifts and battles. Rewards are announced to winners when the event ends; {U.spendOne} prizes are paid by an owner.</Text>
        </Card>
        {(data?.events ?? []).length === 0 && <Text muted style={{ textAlign: 'center' }}>No events yet.</Text>}
        {(data?.events ?? []).map((e) => {
          const phase = eventPhase(e);
          const label = e.status === 'scheduled' ? (phase === 'ended' ? 'ended — ready to finalize' : phase) : e.status;
          return (
            <Card key={e.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="h3" style={{ flexShrink: 1 }}>{e.title}</Text>
                <Text variant="caption" color={phase === 'live' && e.status === 'scheduled' ? c.gold : c.textMuted}>{label}</Text>
              </Row>
              <Text variant="caption" muted>
                {e.kind === 'pk_battle' ? 'PK battle league' : 'Gifting race'} · {e.region ?? 'Worldwide'} · {new Date(e.starts_at).toLocaleDateString()} – {new Date(e.ends_at).toLocaleDateString()}
              </Text>
              <Row gap={8}>
                {(e.status === 'scheduled' || e.status === 'finalized') && <Button title="Leaderboard" size="sm" variant="secondary" onPress={() => router.push(`/events/${e.id}`)} />}
                {e.status === 'draft' && (
                  <Button title="Publish" size="sm" onPress={() => act('upsert_event', {
                    p_id: e.id, p_title: e.title, p_description: e.description, p_kind: e.kind, p_region: e.region, p_starts_at: e.starts_at,
                    p_ends_at: e.ends_at, p_gift_ids: e.gift_ids, p_rewards: e.rewards, p_publish: true,
                  }, reload)} />
                )}
                {e.status === 'scheduled' && phase === 'ended' && <Button title="Finalize" size="sm" onPress={() => act('finalize_event', { p_id: e.id }, reload)} />}
                {(e.status === 'draft' || (e.status === 'scheduled' && phase !== 'ended')) && (
                  <Button title="Cancel" size="sm" variant="danger" onPress={() => confirmThen('Cancel this event?', 'It disappears for everyone and no rewards are given.', 'Cancel event', () => act('cancel_event', { p_id: e.id }, reload))} />
                )}
              </Row>
            </Card>
          );
        })}
      </ScrollView>
    </StateView>
  );
}
