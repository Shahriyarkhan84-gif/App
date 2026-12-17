import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';

import { OwnerControls } from '@/components/admin/OwnerControls';
import { AdminCard, listStyle, useAct } from '@/components/admin/shared';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Button, Chip, Input, Row, Sheet, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { useAsync, useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { formatMoney } from '@/lib/types';

// Admin console batch 1 (Figma "Admin console · admin.zynalive.com · batch 1"): Users, Hosts,
// Live rooms, Payments. Data from the admin_* functions (20261105020000_admin_console.sql).

export type Tone = 'good' | 'warn' | 'bad' | 'muted' | 'live';

export function StatusPill({ label, tone }: { label: string; tone: Tone }) {
  const { c } = useTheme();
  const color = { good: c.success, warn: c.warning, bad: c.danger, muted: c.textMuted, live: c.live }[tone];
  return (
    <Row gap={6} style={{ alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: `${color}29` }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text variant="caption" color={color} style={{ fontWeight: '700' }}>{label}</Text>
    </Row>
  );
}

export function StatTiles({ items }: { items: { value: string; label: string; tone?: Tone }[] }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {items.map((s) => (
        <AdminCard key={s.label} style={{ flexGrow: 1, flexBasis: 150, gap: 2, paddingVertical: 12 }}>
          <Text variant="h2" color={s.tone ? { good: c.success, warn: c.warning, bad: c.danger, muted: c.textMuted, live: c.live }[s.tone] : undefined}
            style={{ fontVariant: ['tabular-nums'] }}>{s.value}</Text>
          <Text variant="caption" muted>{s.label}</Text>
        </AdminCard>
      ))}
    </View>
  );
}

export function Filters<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return <Row gap={8} style={{ flexWrap: 'wrap' }}>{options.map((o) => <Chip key={o} label={o} selected={value === o} onPress={() => onChange(o)} />)}</Row>;
}

/** A table on wide screens; each row stacks into a card on phones. */
export function Table({ head, rows }: { head: { label: string; flex: number }[]; rows: { key: string; cells: ReactNode[] }[] }) {
  const { c } = useTheme();
  const wide = useWindowDimensions().width >= 900;
  if (!wide) {
    return (
      <View style={{ gap: 10 }}>
        {rows.map((r) => (
          <AdminCard key={r.key} style={{ gap: 8 }}>
            {r.cells.map((cell, i) => (
              <Row key={i} gap={8} style={{ justifyContent: 'space-between' }}>
                {i > 0 && !!head[i].label && <Text variant="caption" muted>{head[i].label}</Text>}
                <View style={{ flexShrink: 1, alignItems: i === 0 ? 'flex-start' : 'flex-end', flexGrow: i === 0 ? 1 : 0 }}>{cell}</View>
              </Row>
            ))}
          </AdminCard>
        ))}
      </View>
    );
  }
  return (
    <AdminCard style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
      <Row style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: c.surfaceRaised }}>
        {head.map((h, i) => <Text key={i} variant="caption" muted style={{ flex: h.flex, fontWeight: '700', letterSpacing: 0.6 }}>{h.label.toUpperCase()}</Text>)}
      </Row>
      {rows.map((r) => (
        <Row key={r.key} style={{ paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.divider }}>
          {r.cells.map((cell, i) => <View key={i} style={{ flex: head[i].flex, paddingRight: 8 }}>{cell}</View>)}
        </Row>
      ))}
    </AdminCard>
  );
}

function Person({ name, meta, uri }: { name: string; meta: string; uri?: string | null }) {
  return (
    <Row gap={10} style={{ flexShrink: 1 }}>
      <Avatar uri={uri ?? null} name={name} size={32} />
      <View style={{ flexShrink: 1 }}>
        <Text variant="label" numberOfLines={1}>{name}</Text>
        <Text variant="caption" muted numberOfLines={1}>{meta}</Text>
      </View>
    </Row>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <Input value={value} onChangeText={onChange} placeholder={placeholder} autoCapitalize="none" accessibilityLabel="Search" />;
}

/** Asks for a reason before an action that affects someone (they see the reason). */
export function ReasonSheet({ title, action, danger, visible, onClose, onConfirm }: {
  title: string; action: string; danger?: boolean; visible: boolean; onClose: () => void; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Input label="Reason (the person sees this)" value={reason} onChangeText={setReason} placeholder="e.g. Repeated spam in chat" maxLength={300} multiline />
      <Button title={action} variant={danger ? 'softDanger' : 'primary'} disabled={!ok} onPress={() => { onConfirm(reason.trim()); setReason(''); onClose(); }} />
    </Sheet>
  );
}

function confirmThen(title: string, message: string, label: string, run: () => void) {
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, onPress: run }]);
}

const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString();
const date = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const idText = (n: number | null) => (n ? String(n).replace(/(\d{4})(\d{4})/, '$1 $2') : '—');

// ---------------------------------------------------------------------------------- Users

type UserRow = {
  id: string; display_name: string | null; username: string | null; user_number: number | null; avatar_url: string | null;
  role: string; status: 'active' | 'restricted' | 'banned'; status_until: string | null; country: string | null; created_at: string;
  deleted_at: string | null; coin_balance: number | null; is_host: boolean; open_reports: number;
};
type UserDetail = {
  profile: UserRow & { email: string | null; age_check: string | null; verified_at: string | null };
  wallet: { coin_balance: number; frozen: boolean } | null;
  spent: Record<string, number>;
  gifts_sent_coins: number;
  host: { status: string; verification_status: string; verification_method: string | null; live_seconds: number; agency: string | null; beans_balance: number | null; beans_lifetime: number | null } | null;
  payments: { id: string; provider: string; amount_minor: number; currency: string; coins: number; status: string; created_at: string }[];
  moderation: { action: string; reason: string; expires_at: string | null; source: string; created_at: string }[];
  reports: { reason: string; status: string; created_at: string }[];
};
const USER_FILTERS = ['All', 'Hosts', 'Restricted', 'Banned', 'Staff'] as const;

const statusTone = (u: Pick<UserRow, 'status' | 'deleted_at'>): [string, Tone] =>
  u.deleted_at ? ['Deleted', 'muted'] : u.status === 'banned' ? ['Banned', 'bad'] : u.status === 'restricted' ? ['Restricted', 'warn'] : ['Active', 'good'];

export function UsersSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof USER_FILTERS)[number]>('All');
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<UserRow[]>(supabase, 'admin_users', { p_q: q.trim() || null, p_limit: 100 }), [q]);
  const shown = (data ?? []).filter((u) =>
    filter === 'All' ? true : filter === 'Hosts' ? u.is_host : filter === 'Restricted' ? u.status === 'restricted'
      : filter === 'Banned' ? u.status === 'banned' : ['OWNER_ADMIN', 'SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER'].includes(u.role));
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <SearchBox value={q} onChange={setQ} placeholder="Search name, @username, 8-digit ID or email" />
      <Filters options={USER_FILTERS} value={filter} onChange={setFilter} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: () => shown.length === 0, empty: { title: 'No one found', body: 'Try a name, @username, ID or email.' } })}>
        <Table
          head={[{ label: 'Person', flex: 3 }, { label: 'ID', flex: 1.3 }, { label: 'Status', flex: 1.5 }, { label: U.Spend, flex: 1.2 }, { label: 'Reports', flex: 1 }, { label: 'Joined', flex: 1.4 }, { label: '', flex: 1 }]}
          rows={shown.map((u) => {
            const [label, tone] = statusTone(u);
            return {
              key: u.id,
              cells: [
                <Person key="p" name={u.display_name ?? u.username ?? 'User'} meta={`${u.username ? `@${u.username}` : 'no username'}${u.country ? ` · ${u.country}` : ''}${u.is_host ? ' · host' : ''}`} uri={u.avatar_url} />,
                <Text key="i" style={{ fontVariant: ['tabular-nums'] }}>{idText(u.user_number)}</Text>,
                <StatusPill key="s" label={label} tone={tone} />,
                <Text key="d" style={{ fontVariant: ['tabular-nums'] }}>{fmt(u.coin_balance)}</Text>,
                <Text key="r">{u.open_reports}</Text>,
                <Text key="j" muted>{date(u.created_at)}</Text>,
                <Button key="o" title="Open" size="sm" variant="secondary" onPress={() => setOpen(u.id)} />,
              ],
            };
          })}
        />
      </StateView>
      {open && <UserDetailCard userId={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </ScrollView>
  );
}

function UserDetailCard({ userId, onClose, onChanged }: { userId: string; onClose: () => void; onChanged: () => void }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  const act = useAct();
  const offline = useOffline();
  const [sheet, setSheet] = useState<null | { title: string; action: string; danger?: boolean; run: (reason: string) => void }>(null);
  const { data, error, loading, reload } = useAsync(() => rpc<UserDetail>(supabase, 'admin_user_detail', { p_user: userId }), [userId]);
  const done = () => { reload(); onChanged(); };
  const moderate = (action: string, hours: number | null, label: string, danger = true) =>
    setSheet({ title: `${label}?`, action: label, danger, run: (reason) => void act('apply_moderation_action', { p_user: userId, p_action: action, p_reason: reason, p_hours: hours }, done) });
  const p = data?.profile;
  return (
    <AdminCard style={{ gap: 12, borderWidth: 1, borderColor: c.primary }}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {p && data && (
          <>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Person name={`${p.display_name ?? p.username ?? 'User'} · ID ${idText(p.user_number)}`}
                meta={`${p.email ?? 'no email'} · joined ${date(p.created_at)} · role ${p.role}`} uri={p.avatar_url} />
              <Button title="Close" size="sm" variant="ghost" onPress={onClose} />
            </Row>
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              <StatusPill label={statusTone(p)[0] + (p.status_until ? ` until ${date(p.status_until)}` : '')} tone={statusTone(p)[1]} />
              <StatusPill label={p.age_check === 'adult' ? '18+' : p.age_check === 'minor' ? 'Under 18' : 'Age unknown'} tone={p.age_check === 'adult' ? 'good' : 'warn'} />
              {p.verified_at && <StatusPill label="Hosting verified" tone="good" />}
            </Row>
            <StatTiles items={[
              { value: fmt(data.wallet?.coin_balance), label: `${U.Spend} now${data.wallet?.frozen ? ' (frozen)' : ''}` },
              { value: Object.entries(data.spent).map(([cur, v]) => formatMoney(v, cur)).join(' + ') || '—', label: 'Spent in total' },
              { value: fmt(data.gifts_sent_coins), label: `${U.Spend} gifted` },
              ...(data.host ? [{ value: fmt(data.host.beans_balance), label: `${U.Earn} to withdraw` }] : []),
            ]} />
            {data.host && (
              <Text variant="bodySmall" muted>
                Host · {data.host.status} · ID check {data.host.verification_status}
                {data.host.verification_method ? ` (${data.host.verification_method})` : ''} · {Math.round(data.host.live_seconds / 3600)} h live · agency {data.host.agency ?? 'none'}
              </Text>
            )}
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              {data.host?.verification_status !== 'approved' && (
                <Button title="Verify Zynalive ID" size="sm" onPress={() => confirmThen('Verify Zynalive ID?',
                  `${p.display_name ?? 'This user'} becomes a verified host immediately — badge, go-live and withdrawals unlock, with no ID check required.`,
                  'Verify', () => void act('verify_zynalive_id', { p_user: userId, p_note: null }, done))} />
              )}
              <Button title="Warn" size="sm" variant="secondary" onPress={() => moderate('warning', null, 'Send a warning', false)} />
              <Button title="Restrict 24 h" size="sm" variant="secondary" onPress={() => moderate('temp_restriction', 24, 'Restrict for 24 hours')} />
              <Button title="Ban 7 days" size="sm" variant="softDanger" onPress={() => moderate('temp_ban', 24 * 7, 'Ban for 7 days')} />
              <Button title="Ban" size="sm" variant="softDanger" onPress={() => moderate('permanent_ban', null, 'Ban permanently')} />
              {p.status !== 'active' && !p.deleted_at && (
                <Button title="Lift restriction" size="sm" onPress={() => setSheet({ title: 'Lift the restriction?', action: 'Lift restriction',
                  run: (reason) => void act('admin_lift_restriction', { p_user: userId, p_reason: reason }, done) })} />
              )}
              <Button title="View profile" size="sm" variant="ghost" onPress={() => router.push({ pathname: '/user/[id]', params: { id: userId } })} />
            </Row>
            <OwnerControls userId={userId} />
            {data.moderation.length > 0 && (
              <View style={{ gap: 4 }}>
                <Text variant="label">History</Text>
                {data.moderation.map((m, i) => <Text key={i} variant="caption" muted>{date(m.created_at)} · {m.action.replace(/_/g, ' ')} ({m.source}) · {m.reason}</Text>)}
              </View>
            )}
            {data.reports.length > 0 && (
              <View style={{ gap: 4 }}>
                <Text variant="label">Reports about them</Text>
                {data.reports.map((r, i) => <Text key={i} variant="caption" muted>{date(r.created_at)} · {r.status} · {r.reason}</Text>)}
              </View>
            )}
            {data.payments.length > 0 && (
              <View style={{ gap: 4 }}>
                <Text variant="label">Recent payments</Text>
                {data.payments.map((x) => <Text key={x.id} variant="caption" muted>{date(x.created_at)} · {formatMoney(x.amount_minor, x.currency)} · {fmt(x.coins)} {U.spend} · {x.provider} · {x.status}</Text>)}
              </View>
            )}
          </>
        )}
      </StateView>
      {sheet && <ReasonSheet visible title={sheet.title} action={sheet.action} danger={sheet.danger} onClose={() => setSheet(null)} onConfirm={sheet.run} />}
    </AdminCard>
  );
}

// ---------------------------------------------------------------------------------- Hosts

type HostRow = {
  user_id: string; display_name: string | null; username: string | null; user_number: number | null; avatar_url: string | null;
  status: 'active' | 'suspended'; verification_status: string; agency: string | null; live_seconds: number; created_at: string;
  live: boolean; beans_balance: number | null; beans_lifetime: number | null;
};
const HOST_FILTERS = ['All', 'Live now', 'Not verified', 'Suspended'] as const;

export function HostsSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof HOST_FILTERS)[number]>('All');
  const [sheet, setSheet] = useState<null | { host: HostRow; to: 'active' | 'suspended' }>(null);
  const status = filter === 'Not verified' ? 'unverified' : filter === 'Suspended' ? 'suspended' : null;
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<HostRow[]>(supabase, 'admin_hosts', { p_q: q.trim() || null, p_status: status, p_limit: 100 }), [q, status]);
  const shown = (data ?? []).filter((h) => (filter === 'Live now' ? h.live : true));
  const verified = (v: string): [string, Tone] => (v === 'approved' ? ['Verified', 'good'] : v === 'declined' ? ['Declined', 'bad'] : v === 'unverified' ? ['Not started', 'muted'] : ['In review', 'warn']);
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <SearchBox value={q} onChange={setQ} placeholder="Search host name, @username or ID" />
      <Filters options={HOST_FILTERS} value={filter} onChange={setFilter} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: () => shown.length === 0, empty: { title: 'No hosts here', body: 'Change the filter or search.' } })}>
        <Table
          head={[{ label: 'Host', flex: 3 }, { label: 'Agency', flex: 1.6 }, { label: 'ID check', flex: 1.4 }, { label: 'Live time', flex: 1.1 }, { label: U.Earn, flex: 1.2 }, { label: 'Status', flex: 1.3 }, { label: '', flex: 1.2 }]}
          rows={shown.map((h) => ({
            key: h.user_id,
            cells: [
              <Person key="p" name={h.display_name ?? h.username ?? 'Host'} meta={`ID ${idText(h.user_number)}`} uri={h.avatar_url} />,
              <Text key="a" muted={!h.agency}>{h.agency ?? '—'}</Text>,
              <StatusPill key="v" label={verified(h.verification_status)[0]} tone={verified(h.verification_status)[1]} />,
              <Text key="t" style={{ fontVariant: ['tabular-nums'] }}>{Math.round(h.live_seconds / 3600)} h</Text>,
              <Text key="b" style={{ fontVariant: ['tabular-nums'] }}>{fmt(h.beans_balance)}</Text>,
              <StatusPill key="s" label={h.status === 'suspended' ? 'Suspended' : h.live ? 'Live' : 'Active'} tone={h.status === 'suspended' ? 'bad' : h.live ? 'live' : 'good'} />,
              <Row key="x" gap={6}>
                {h.verification_status !== 'approved' && (
                  <Button title="Verify" size="sm" onPress={() => confirmThen('Verify Zynalive ID?',
                    `${h.display_name ?? 'This host'} becomes verified immediately, with no ID check required.`,
                    'Verify', () => void act('verify_zynalive_id', { p_user: h.user_id, p_note: null }, reload))} />
                )}
                {h.status === 'suspended'
                  ? <Button title="Restore" size="sm" onPress={() => setSheet({ host: h, to: 'active' })} />
                  : <Button title="Suspend" size="sm" variant="softDanger" onPress={() => setSheet({ host: h, to: 'suspended' })} />}
              </Row>,
            ],
          }))}
        />
      </StateView>
      {sheet && (
        <ReasonSheet visible danger={sheet.to === 'suspended'}
          title={sheet.to === 'suspended' ? `Suspend ${sheet.host.display_name ?? 'this host'}?` : `Restore ${sheet.host.display_name ?? 'this host'}?`}
          action={sheet.to === 'suspended' ? 'Suspend hosting' : 'Restore hosting'}
          onClose={() => setSheet(null)}
          onConfirm={(reason) => void act('admin_set_host_status', { p_user: sheet.host.user_id, p_status: sheet.to, p_reason: reason }, reload)} />
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------------- Live rooms

type LiveRow = {
  room_id: string; title: string | null; mode: string | null; viewers: number | null; category: string | null; cover_url: string | null;
  host_id: string; host_name: string | null; user_number: number | null; started_at: string | null; gift_coins: number; paused: boolean | null; open_reports: number;
};

export function LiveRoomsSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const [ending, setEnding] = useState<LiveRow | null>(null);
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<LiveRow[]>(supabase, 'admin_live_rooms'), []);
  const rows = data ?? [];
  const since = (s: string | null) => (s ? `since ${new Date(s).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : 'starting');
  return (
    <ScrollView contentContainerStyle={listStyle}>
      <StatTiles items={[
        { value: fmt(rows.length), label: 'Live now', tone: 'live' },
        { value: fmt(rows.reduce((a, r) => a + (r.viewers ?? 0), 0)), label: 'Watching' },
        { value: fmt(rows.reduce((a, r) => a + r.gift_coins, 0)), label: `${U.Spend} in these lives`, tone: 'warn' },
        { value: fmt(rows.filter((r) => r.open_reports > 0).length), label: 'Hosts with reports', tone: 'warn' },
      ]} />
      <Row style={{ justifyContent: 'flex-end' }}>
        <Button title="Refresh" size="sm" variant="secondary" onPress={reload} icon={<Ionicons name="refresh" size={14} color={c.text} />} />
      </Row>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'Nobody is live', body: 'Live rooms show up here while they run.' } })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {rows.map((r) => (
            <AdminCard key={r.room_id} style={{ flexGrow: 1, flexBasis: 240, maxWidth: 360, gap: 8, borderWidth: r.open_reports ? 1 : 0, borderColor: c.warning }}>
              <Row gap={6} style={{ flexWrap: 'wrap' }}>
                <StatusPill label={`LIVE · ${r.mode ?? 'solo'}`} tone="live" />
                {r.paused && <StatusPill label="Paused" tone="warn" />}
                {r.open_reports > 0 && <StatusPill label={`${r.open_reports} reports`} tone="warn" />}
              </Row>
              <Text variant="label" numberOfLines={1}>{r.title || 'Untitled live'}</Text>
              <Text variant="caption" muted>{r.host_name ?? 'Host'} · ID {idText(r.user_number)} · {fmt(r.viewers)} watching · {since(r.started_at)} · {fmt(r.gift_coins)} {U.spend}</Text>
              <Row gap={8}>
                <Button title="Watch" size="sm" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/live/[roomId]', params: { roomId: r.room_id } })} />
                <Button title="End live" size="sm" variant="softDanger" style={{ flex: 1 }} disabled={offline} onPress={() => setEnding(r)} />
              </Row>
            </AdminCard>
          ))}
        </View>
      </StateView>
      {ending && (
        <ReasonSheet visible danger title={`End ${ending.host_name ?? 'this host'}'s live?`} action="End live" onClose={() => setEnding(null)}
          onConfirm={(reason) => void act('admin_end_live', { p_room: ending.room_id, p_reason: reason }, reload)} />
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------------- Payments

type PaymentRow = {
  id: string; user_id: string; display_name: string | null; user_number: number | null; provider: string; provider_ref: string | null;
  amount_minor: number; currency: string; coins: number; status: string; paid_at: string | null; created_at: string; agency: string | null;
};
const PAY_FILTERS = ['All', 'Paid', 'Pending', 'Refunded', 'Disputed', 'Failed'] as const;
const PROVIDERS: Record<string, string> = { stripe: 'Stripe', google_play: 'Google Play', app_store: 'App Store', recharge: 'Website' };

export function PaymentsSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof PAY_FILTERS)[number]>('All');
  const status = filter === 'All' ? null : filter === 'Disputed' ? 'disputed' : filter.toLowerCase();
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<PaymentRow[]>(supabase, 'admin_payments', { p_q: q.trim() || null, p_status: status, p_limit: 100 }), [q, status]);
  const tone = (s: string): Tone => (s === 'paid' ? 'good' : s === 'refunded' ? 'warn' : s.startsWith('dispute') || s === 'failed' ? 'bad' : 'muted');
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <SearchBox value={q} onChange={setQ} placeholder="Search buyer, ID, payment id or Stripe reference" />
      <Filters options={PAY_FILTERS} value={filter} onChange={setFilter} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No payments', body: 'Change the filter or search.' } })}>
        <Table
          head={[{ label: 'Buyer', flex: 3 }, { label: 'Amount', flex: 1.3 }, { label: U.Spend, flex: 1.1 }, { label: 'Provider', flex: 1.3 }, { label: 'Status', flex: 1.3 }, { label: 'Date', flex: 1.5 }]}
          rows={(data ?? []).map((x) => ({
            key: x.id,
            cells: [
              <Person key="p" name={x.display_name ?? 'User'} meta={`ID ${idText(x.user_number)}${x.agency ? ` · via ${x.agency}` : ''}`} />,
              <Text key="a" variant="label" style={{ fontVariant: ['tabular-nums'] }}>{formatMoney(x.amount_minor, x.currency)}</Text>,
              <Text key="c" style={{ fontVariant: ['tabular-nums'] }}>{fmt(x.coins)}</Text>,
              <Text key="v">{PROVIDERS[x.provider] ?? x.provider}</Text>,
              <StatusPill key="s" label={x.status.replace(/_/g, ' ')} tone={tone(x.status)} />,
              <Text key="d" muted selectable>{new Date(x.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>,
            ],
          }))}
        />
      </StateView>
    </ScrollView>
  );
}
