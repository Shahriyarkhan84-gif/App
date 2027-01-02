import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { ScrollView, View } from 'react-native';

import { AdminCard, listStyle, useAct } from '@/components/admin/shared';
import { OwnerControls } from '@/components/admin/OwnerControls';
import {
  ageCheckTone, date, fmt, idText, Person, ReasonSheet, statusTone, StatTiles, StatusPill,
  type UserDetail,
} from '@/components/admin/ConsoleSections';
import { PressScale } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Button, Row, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { useAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { formatMoney } from '@/lib/types';

/**
 * The Users → user-detail card, split into 4 separate pages (owner's pick, Option 1 of the Canva
 * "page split" round, 19 Dec 2026): an Overview hub plus Moderation actions, Owner controls and
 * History each on their own page, hub-and-spoke, with their own back buttons. Shared here so the
 * owner/admin route files (src/app/{owner,admin}/users/[id]/*.tsx) stay thin wrappers — same data,
 * same RPCs as the old in-place panel, just reorganised into pages. Scope is this card only.
 */

type Variant = 'owner' | 'admin';

function consoleHome(variant: Variant) {
  return variant === 'owner' ? '/owner' : '/admin';
}
function overviewPath(variant: Variant, userId: string) {
  return `${consoleHome(variant)}/users/${userId}` as const;
}

function DetailTopBar({ title, fallbackHref }: { title: string; fallbackHref: string }) {
  const { c } = useTheme();
  return (
    <Row style={{ height: 56, paddingHorizontal: 16, alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.surfaceRaised }}>
      <PressScale onPress={() => (router.canGoBack() ? router.back() : router.replace(fallbackHref as never))} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={22} color={c.text} />
      </PressScale>
      <Text variant="h3" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</Text>
    </Row>
  );
}

function useUserDetail(userId: string) {
  const supabase = useSupabase();
  const act = useAct();
  const { data, error, loading, reload } = useAsync(() => rpc<UserDetail>(supabase, 'admin_user_detail', { p_user: userId }), [userId], `admin_user_detail:${userId}`);
  return { data, error, loading, reload, act, done: () => reload() };
}

function NavRow({ icon, label, sub, onPress }: { icon: ComponentProps<typeof Ionicons>['name']; label: string; sub?: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <AdminCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.glassFill, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={19} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="label">{label}</Text>
          {!!sub && <Text variant="caption" muted numberOfLines={1}>{sub}</Text>}
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
      </AdminCard>
    </PressScale>
  );
}

function DetailHeader({ data }: { data: UserDetail }) {
  const p = data.profile;
  const [statusLabel, statusPillTone] = statusTone(p);
  const [ageLabel, ageTone] = ageCheckTone(p.age_check);
  return (
    <>
      <Person name={`${p.display_name ?? p.username ?? 'User'} · ID ${idText(p.user_number)}`}
        meta={`${p.email ?? 'no email'} · joined ${date(p.created_at)} · role ${p.role}`} uri={p.avatar_url} />
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        <StatusPill label={statusLabel + (p.status_until ? ` until ${date(p.status_until)}` : '')} tone={statusPillTone} />
        <StatusPill label={ageLabel} tone={ageTone} />
        {p.verified_at && <StatusPill label="Hosting verified" tone="good" />}
      </Row>
    </>
  );
}

// ---------------------------------------------------------------------------------- Overview

export function UserOverviewPage({ variant, userId }: { variant: Variant; userId: string }) {
  const offline = useOffline();
  const { data, error, loading, reload } = useUserDetail(userId);
  const p = data?.profile;
  const base = overviewPath(variant, userId);
  return (
    <View style={{ flex: 1 }}>
      <DetailTopBar title={p ? (p.display_name ?? p.username ?? 'User') : 'User'} fallbackHref={consoleHome(variant)} />
      <ScrollView contentContainerStyle={listStyle}>
        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
          {p && data && (
            <>
              <AdminCard style={{ gap: 10 }}>
                <DetailHeader data={data} />
              </AdminCard>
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
              <NavRow icon="shield-checkmark-outline" label="Moderation actions" sub="Verify, warn, restrict or ban" onPress={() => router.push(`${base}/moderation` as never)} />
              <NavRow icon="key-outline" label="Owner controls" sub="Home pin, cover, staff password" onPress={() => router.push(`${base}/owner-controls` as never)} />
              <NavRow icon="time-outline" label="History" sub={`${data.moderation.length} moderation · ${data.reports.length} reports · ${data.payments.length} payments`} onPress={() => router.push(`${base}/history` as never)} />
              <Button title="View public profile" variant="ghost" onPress={() => router.push({ pathname: '/user/[id]', params: { id: userId } })} />
            </>
          )}
        </StateView>
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------------- Moderation

function confirmThen(title: string, message: string, label: string, run: () => void) {
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, onPress: run }]);
}

export function UserModerationPage({ variant, userId }: { variant: Variant; userId: string }) {
  const offline = useOffline();
  const { data, error, loading, reload, act, done } = useUserDetail(userId);
  const [sheet, setSheet] = useState<null | { title: string; action: string; danger?: boolean; run: (reason: string) => void }>(null);
  const p = data?.profile;
  const moderate = (action: string, hours: number | null, label: string, danger = true) =>
    setSheet({ title: `${label}?`, action: label, danger, run: (reason) => void act('apply_moderation_action', { p_user: userId, p_action: action, p_reason: reason, p_hours: hours }, done) });
  return (
    <View style={{ flex: 1 }}>
      <DetailTopBar title="Moderation actions" fallbackHref={overviewPath(variant, userId)} />
      <ScrollView contentContainerStyle={listStyle}>
        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
          {p && data && (
            <>
              <AdminCard style={{ gap: 10 }}><DetailHeader data={data} /></AdminCard>
              <Row gap={8} style={{ flexWrap: 'wrap' }}>
                {data.host?.verification_status !== 'approved' && (
                  <Button title="Verify Zynalive ID" size="sm" onPress={() => confirmThen('Verify Zynalive ID?',
                    `${p.display_name ?? 'This user'} becomes a verified host immediately — badge, go-live and withdrawals unlock. Their ID must already be checked and approved, or this will be refused.`,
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
              </Row>
            </>
          )}
        </StateView>
      </ScrollView>
      {sheet && <ReasonSheet visible title={sheet.title} action={sheet.action} danger={sheet.danger} onClose={() => setSheet(null)} onConfirm={sheet.run} />}
    </View>
  );
}

// ---------------------------------------------------------------------------------- Owner controls

export function UserOwnerControlsPage({ variant, userId }: { variant: Variant; userId: string }) {
  const offline = useOffline();
  const { data, error, loading, reload } = useUserDetail(userId);
  return (
    <View style={{ flex: 1 }}>
      <DetailTopBar title="Owner controls" fallbackHref={overviewPath(variant, userId)} />
      <ScrollView contentContainerStyle={listStyle}>
        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
          {data && (
            <>
              <AdminCard style={{ gap: 10 }}><DetailHeader data={data} /></AdminCard>
              <AdminCard><OwnerControls userId={userId} /></AdminCard>
            </>
          )}
        </StateView>
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------------- History

export function UserHistoryPage({ variant, userId }: { variant: Variant; userId: string }) {
  const offline = useOffline();
  const { data, error, loading, reload } = useUserDetail(userId);
  return (
    <View style={{ flex: 1 }}>
      <DetailTopBar title="History" fallbackHref={overviewPath(variant, userId)} />
      <ScrollView contentContainerStyle={listStyle}>
        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => !d.moderation.length && !d.reports.length && !d.payments.length, empty: { title: 'Nothing yet', body: 'No moderation history, reports or payments.' } })}>
          {data && (
            <>
              <AdminCard style={{ gap: 10 }}><DetailHeader data={data} /></AdminCard>
              {data.moderation.length > 0 && (
                <AdminCard style={{ gap: 4 }}>
                  <Text variant="label">Moderation</Text>
                  {data.moderation.map((m, i) => <Text key={i} variant="caption" muted>{date(m.created_at)} · {m.action.replace(/_/g, ' ')} ({m.source}) · {m.reason}</Text>)}
                </AdminCard>
              )}
              {data.reports.length > 0 && (
                <AdminCard style={{ gap: 4 }}>
                  <Text variant="label">Reports about them</Text>
                  {data.reports.map((r, i) => <Text key={i} variant="caption" muted>{date(r.created_at)} · {r.status} · {r.reason}</Text>)}
                </AdminCard>
              )}
              {data.payments.length > 0 && (
                <AdminCard style={{ gap: 4 }}>
                  <Text variant="label">Recent payments</Text>
                  {data.payments.map((x) => <Text key={x.id} variant="caption" muted>{date(x.created_at)} · {formatMoney(x.amount_minor, x.currency)} · {fmt(x.coins)} {U.spend} · {x.provider} · {x.status}</Text>)}
                </AdminCard>
              )}
            </>
          )}
        </StateView>
      </ScrollView>
    </View>
  );
}
