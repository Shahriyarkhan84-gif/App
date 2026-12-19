import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { ActionQueue, AdminBackdrop, AdminSidebar, KpiStrip, MobileBriefing, type Kpi, type NavGroup } from '@/components/admin/Dashboard';
import { ConsoleTopNav } from '@/components/admin/ConsoleTopNav';
import { brand, U } from '@/lib/brand';
import { FadeIn, Pop, PressScale } from '@/components/Motion';
import { DiamondBalanceCard, SendDiamondsCard, TransferHistory, type TransferEntry } from '@/components/DiamondTransfer';
import { PortalNoAccess } from '@/components/PortalNoAccess';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffSecurityCard, StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Bean, Button, Chip, compactNumber, GlassPanel, HostBadge, Screen, type IconName, Row, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { agencyDashboardRows, topHostsByEarnings, type Portal, type PortalApplication } from '@/lib/agencyDashboard';
import { rpc } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { portalsInApp } from '@/lib/portals';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { shareMessage } from '@/lib/share';

/** 'Dashboard' (Option B home page, owner picked 18 Dec 2026 for all four consoles) now has a phone
 * chip too, and is the default tab everywhere — it used to be wide-sidebar only. */
const TABS = ['Dashboard', 'Make Money', 'Manage', 'Data'] as const;
type Tab = (typeof TABS)[number];

/** Wide (web) sidebar for the agency console, matching the architecture-doc's "Agency dashboard" list
 * (owner, 18 Dec 2026). Each item points at the existing tab that already covers it — this round gives
 * the agency portal the same shell as owner/admin, not new screens. Money-only rows (agent role can't
 * see balances or earnings data) are left empty/disabled rather than hidden, so the item is still visible
 * but explains itself via the "not built yet" style alert `AdminSidebar` already shows for empty items. */
function agencyNavGroups(money: boolean): NavGroup[] {
  return [{ title: 'Agency dashboard', items: [
    { name: 'Dashboard', icon: 'home-outline', sections: ['Dashboard'] },
    { name: 'Recruit Hosts', icon: 'person-add-outline', sections: ['Make Money'] },
    { name: 'Invite New Hosts', icon: 'share-social-outline', sections: ['Make Money'] },
    { name: 'Manage Hosts', icon: 'people-outline', sections: ['Manage'] },
    { name: 'Agency Wallet', icon: 'wallet-outline', sections: money ? ['Manage'] : [] },
    { name: 'Withdrawal Requests', icon: 'trending-up-outline', sections: ['Make Money'] },
    { name: 'Host Earnings', icon: 'cash-outline', sections: money ? ['Data'] : [] },
    { name: 'Agency Statistics', icon: 'bar-chart-outline', sections: money ? ['Data'] : [] },
    { name: 'Host Performance', icon: 'trophy-outline', sections: ['Manage'] },
    { name: 'Agency Reports', icon: 'document-text-outline', sections: money ? ['Data'] : [] },
    { name: 'Training', icon: 'school-outline', sections: [] },
  ] }];
}

/** Agency center: commission ring, Make Money / Manage / Data tabs, the 4-digit code, hosts and applications. */
export default function AgencyPortalScreen() {
  return <StaffTwoStepGate portal="agency portal"><AgencyPortal /></StaffTwoStepGate>;
}

function AgencyPortal() {
  // The phone app links out: the portal has its own web address (agency.<site>).
  return portalsInApp ? <AgencyPortalScreenInner /> : <PortalOnWeb portal="agency" />;
}

function AgencyPortalScreenInner() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const wide = useWindowDimensions().width >= 900;
  const [tab, setTab] = useState<Tab>('Dashboard');
  const [list, setList] = useState<'Hosts' | 'Applications'>('Hosts');
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<Portal>(supabase, 'agency_portal', {}), [], 'agency');
  const money = data?.role === 'admin' || data?.role === 'manager';
  // Rate and today's numbers come from agency_stats (admins and managers only).
  const stats = useFocusedAsync(
    () => (data && money ? rpc<AgencyStats>(supabase, 'agency_stats', { p_agency: data.agency.id, p_days: 30 }) : Promise.resolve(null)),
    [data?.agency.id, money], `agency-stats:${data?.agency.id ?? ''}:30`);

  if (error && errorCode(error) === 'not_agency_member') {
    return <PortalNoAccess title="No agency yet" body={`The agency portal is for agency owners and staff. Ask ${brand.name} to set up your agency.`} />;
  }

  const verify = (userId: string, name: string) => {
    Alert.alert('Verify Zynalive ID?', `${name} becomes a verified host immediately — badge, go-live and withdrawals unlock, with no ID check required.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Verify', onPress: () => void (async () => {
        try { await rpc(supabase, 'verify_zynalive_id', { p_user: userId, p_note: null }); reload(); }
        catch (e) { Alert.alert('Could not verify', friendlyError(e)); }
      })() },
    ]);
  };

  const shareCode = (p: Portal) =>
    shareMessage(`Join ${p.agency.name} on ${brand.name}! When you verify for hosting, enter agency code ${p.agency.code}.`);
  // Reseller link: customers pay by card for any ID on the website; those sales carry the agency.
  const rechargeLink = (p: Portal) => `${brand.website.replace(/\/$/, '')}/recharge?a=${encodeURIComponent(p.agency.code)}`;
  const shareLink = (p: Portal) => shareMessage(`Recharge ${brand.name} ${U.spend} with ${p.agency.name}: ${rechargeLink(p)}`);
  const active = data?.agency.status === 'active';

  return (
    <Screen edges={['bottom']} style={wide ? { flex: 1 } : undefined}>
      {/* Wide (web) gets ConsoleTopNav instead; the native header stays for the phone app (owner, 18 Dec 2026). */}
      <Stack.Screen options={{ title: 'Agency center', headerShown: !wide }} />
      <AdminBackdrop role="agency" />
      {wide && <ConsoleTopNav title="Agency console · agency.zynalive.com" />}
      <View style={wide ? { flex: 1, flexDirection: 'row' } : { flex: 1 }}>
        {wide && (
          <AdminSidebar section={tab} groups={agencyNavGroups(money)} counts={null} onSelect={(s) => setTab(s as Tab)} />
        )}
        <View style={{ flex: 1 }}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            {/* Only while the password or two-step is missing; hidden once the account is secured (owner, 21 Nov 2026). */}
            <StaffSecurityCard role="Agency" />
            <FadeIn style={{ alignItems: 'center', gap: 6 }}>
              <CommissionRing pct={stats.data?.rate_pct ?? null} />
              <Text variant="h1" color={c.text} style={{ textAlign: 'center' }}>{data.agency.name}</Text>
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2 }} color={c.primary}>
                {(data.role === 'admin' ? 'Owner' : data.role === 'manager' ? 'Manager' : 'Agent').toUpperCase()}  ·  CODE {data.agency.code}
              </Text>
              {!active && <Text variant="caption" color={c.danger}>Suspended</Text>}
            </FadeIn>

            {!wide && (
            <View accessibilityRole="tablist" style={{ flexDirection: 'row' }}>
              {TABS.map((t) => (
                <PressScale key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}
                  style={{ flex: 1, alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                  <Text style={{ fontFamily: tab === t ? fonts.bold : fonts.medium, fontSize: 15 }} color={tab === t ? c.primary : c.textMuted}>{t}</Text>
                  <View style={{ width: 40, height: 3, borderRadius: 2, backgroundColor: tab === t ? c.primary : 'transparent' }} />
                </PressScale>
              ))}
            </View>
            )}

            {/* Option B dashboard home page (owner picked 18 Dec 2026, all four consoles): a slim KPI
                strip/chip row, then the urgency-ranked queue, then a de-emphasized rollup — same shape
                as owner/admin's Briefing section. Phones get the segmented Overview/Queue tabs +
                horizontal KPI chips (MobileBriefing); agency has no health check, so no Health tab. */}
            {tab === 'Dashboard' && (() => {
              const kpiItems: Kpi[] = [
                { label: 'Hosts', value: String(data.stats.hosts) },
                { label: 'Live now', value: String(data.stats.live_now) },
                { label: 'Verified', value: String(data.stats.verified) },
                ...(money && stats.data?.rate_pct != null ? [{ label: 'Commission', value: `${stats.data.rate_pct}%` } as Kpi] : []),
              ];
              const queueRows = agencyDashboardRows(data).map((r) => ({
                ...r,
                onPress: r.key === 'applications' ? () => { setTab('Manage'); setList('Applications'); }
                  : r.key === 'verify' ? () => { setTab('Manage'); setList('Hosts'); }
                  : undefined,
              }));
              const topHosts = topHostsByEarnings(data.hosts).length > 0 ? (
                <AgencyCard>
                  <Text variant="h3" color={c.text}>Top hosts by earnings</Text>
                  {topHostsByEarnings(data.hosts).map((h) => (
                    <Row key={h.user_id} style={{ justifyContent: 'space-between' }}>
                      <Text color={c.text}>{h.display_name ?? h.username ?? 'Host'}</Text>
                      <Row gap={4}><Bean size={14} /><Text variant="label" color={c.text}>{compactNumber(h.earnings_lifetime ?? 0)}</Text></Row>
                    </Row>
                  ))}
                </AgencyCard>
              ) : <Text muted>No hosts yet.</Text>;

              return wide ? (
                <>
                  <KpiStrip items={kpiItems} role="agency" />
                  <ActionQueue title="Needs your attention" rows={queueRows} />
                  {topHosts}
                </>
              ) : (
                <MobileBriefing kpis={kpiItems} role="agency" queueTitle="Needs your attention" queueRows={queueRows} overview={topHosts} />
              );
            })()}

            {tab === 'Make Money' && (
              <>
                {money && (
                  <AgencyCard>
                    <StatRow items={[
                      ['Hosts today', stats.data ? compactNumber(stats.data.totals.today_host_beans) : '—'],
                      ['Commission 30d', stats.data ? rs(stats.data.totals.commission_minor) : '—'],
                      ['Host earnings', data.stats.earnings_lifetime != null ? compactNumber(data.stats.earnings_lifetime) : '—'],
                    ]} />
                    {data.role === 'admin' && <Button title="Withdraw" onPress={() => router.push('/earnings')} />}
                  </AgencyCard>
                )}
                <AgencyCard>
                  <Text variant="h3" color={c.text}>Earning tools</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
                    {active && <Tool icon="person-add-outline" label="Add host" onPress={() => void shareCode(data)} />}
                    {active && <Tool icon="share-social-outline" label="Share code" onPress={() => void shareCode(data)} />}
                    {money && <Tool icon="diamond-outline" label="Diamonds" onPress={() => setTab('Manage')} />}
                    {active && <Tool icon="link-outline" label="Recharge" onPress={() => void shareLink(data)} />}
                    {data.role === 'admin' && <Tool icon="wallet-outline" label="Withdraw" onPress={() => router.push('/earnings')} />}
                    <Tool icon="headset-outline" label="Support" onPress={() => router.push('/support')} />
                  </View>
                </AgencyCard>
                <AgencyCard>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="label" color={c.text}>Your agency code</Text>
                    <Row gap={4}><Ionicons name="lock-closed" size={12} color={c.primary} /><Text variant="caption" color={c.primary}>Permanent</Text></Row>
                  </Row>
                  <View accessible accessibilityLabel={`Agency code ${data.agency.code.split('').join(' ')}`} style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
                    {data.agency.code.split('').map((d, i) => (
                      <Pop key={`${i}-${d}`} delay={200 + i * 90} from={0.5}>
                        <View style={{ width: 58, height: 68, borderRadius: 14, borderWidth: 1, borderColor: `${c.primary}45`, backgroundColor: `${c.primary}14` }}>
                          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                            <Text variant="display" selectable color={c.primary} style={{ fontSize: 36, lineHeight: 44 }}>{d}</Text>
                          </View>
                        </View>
                      </Pop>
                    ))}
                  </View>
                  <Text variant="bodySmall" color={c.textMuted}>New hosts enter this code in “Verify with Didit”. Once they pass, they join your agency automatically.</Text>
                </AgencyCard>
                {active && (
                  <AgencyCard>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text variant="label" color={c.text}>Recharge link</Text>
                      <Ionicons name="link-outline" size={18} color={c.primary} />
                    </Row>
                    <Text variant="bodySmall" selectable color={c.primary}>{rechargeLink(data)}</Text>
                    <Text variant="caption" color={c.textMuted}>Send this to your customers. They pay by card for any {brand.name} ID, and every sale through it counts for your agency.</Text>
                  </AgencyCard>
                )}
              </>
            )}

            {tab === 'Manage' && (
              <>
                <AgencyCard>
                  <StatRow items={[['My hosts', String(data.stats.hosts)], ['Live now', String(data.stats.live_now)], ['To review', String(data.stats.in_review)]]} />
                </AgencyCard>
                <Row gap={8}>
                  {(['Hosts', 'Applications'] as const).map((t) => <Chip key={t} label={t === 'Applications' && data.stats.in_review ? `${t} · ${data.stats.in_review}` : t} selected={list === t} onPress={() => setList(t)} />)}
                </Row>
                {list === 'Hosts' && (data.hosts.length === 0 ? (
                  <Empty icon="people-outline" title="No hosts yet" body="Share your agency code with new hosts to get started." />
                ) : (
                  <AgencyCard style={{ gap: 0, paddingVertical: 4 }}>
                    {data.hosts.map((h, i) => (
                      <View key={h.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, borderBottomWidth: i === data.hosts.length - 1 ? 0 : 1, borderBottomColor: c.border }}>
                        <PressScale scaleTo={0.98} onPress={() => router.push({ pathname: '/user/[id]', params: { id: h.user_id } })} accessibilityRole="button"
                          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                          <Text style={{ fontFamily: fonts.bold, fontSize: 16, width: 18 }} color={i === 0 ? c.primary : c.textFaint}>{i + 1}</Text>
                          <Avatar uri={h.avatar_url} name={h.display_name ?? h.username} size={42} ring={h.live ? c.primary : undefined} />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Row gap={6}>
                              <Text variant="label" color={c.text} numberOfLines={1} style={{ flexShrink: 1 }}>{h.display_name ?? h.username ?? 'Host'}</Text>
                              {h.verification_status === 'approved' && <HostBadge small />}
                            </Row>
                            <Text variant="caption" color={h.live ? c.primary : c.textMuted}>ID {h.user_number ?? '—'}{h.live ? ' · Live now' : ''}{h.status !== 'active' ? ' · Suspended' : ''}</Text>
                          </View>
                          {h.earnings_lifetime != null && (
                            <Row gap={4}><Bean size={14} /><Text variant="label" color={c.text}>{compactNumber(h.earnings_lifetime)}</Text></Row>
                          )}
                        </PressScale>
                        {money && active && h.verification_status !== 'approved' && (
                          <Button title="Verify" size="sm" onPress={() => verify(h.user_id, h.display_name ?? h.username ?? 'This host')} />
                        )}
                      </View>
                    ))}
                  </AgencyCard>
                ))}
                {list === 'Applications' && (data.applications.length === 0 ? (
                  <Empty icon="document-text-outline" title="No applications yet" body="Applications that use your code appear here." />
                ) : (
                  <AgencyCard style={{ gap: 0, paddingVertical: 4 }}>
                    {data.applications.map((a, i) => (
                      <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: i === data.applications.length - 1 ? 0 : 1, borderBottomColor: c.border }}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text variant="label" color={c.text} numberOfLines={1}>{a.full_name}</Text>
                          <Text variant="caption" color={c.textMuted}>
                            ID {a.user_number ?? '—'}{a.phone ? ` · ${a.phone}` : ''} · {new Date(a.created_at).toLocaleDateString()}
                          </Text>
                        </View>
                        {money && active && a.status === 'in_review' && (
                          <Button title="Verify" size="sm" onPress={() => verify(a.user_id, a.full_name)} />
                        )}
                        <StatusPill status={a.status} />
                      </View>
                    ))}
                  </AgencyCard>
                ))}
                {/* Diamond balance the agency bought from the owner; admins and managers send it to buyers. */}
                {money && <AgencyBalanceSection agencyId={data.agency.id} active={active} />}
              </>
            )}

            {tab === 'Data' && (money
              ? <DataTab agencyId={data.agency.id} inReview={data.stats.in_review} />
              : <Empty icon="document-text-outline" title="For owners and managers" body="Agency earnings are shown to the agency owner and managers." />)}
          </ScrollView>
        )}
      </StateView>
        </View>
      </View>
    </Screen>
  );
}

type AgencyStats = {
  days_count: number;
  rate_pct: number | null;
  days: { day: string; host_beans: number; commission_minor: number }[];
  totals: { host_beans: number; today_host_beans: number; commission_minor: number; cashout_beans: number };
  hosts: { new: number; earning: number; live_seconds: number };
};

const PERIODS = [7, 30, 90] as const;

/** Data tab: commission and host earnings over 7 / 30 / 90 days, with a daily bar chart and host numbers. */
function DataTab({ agencyId, inReview }: { agencyId: string; inReview: number }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const { data, error, loading, reload } = useFocusedAsync(
    () => rpc<AgencyStats>(supabase, 'agency_stats', { p_agency: agencyId, p_days: days }), [agencyId, days], `agency-stats:${agencyId}:${days}`);
  const max = Math.max(1, ...(data?.days.map((d) => Number(d.host_beans)) ?? [1]));
  const hours = data ? Math.floor(data.hosts.live_seconds / 3600) : 0;
  const mins = data ? Math.floor((data.hosts.live_seconds % 3600) / 60) : 0;
  return (
    <View style={{ gap: 16 }}>
      <Row gap={8}>
        {PERIODS.map((p) => <Chip key={p} label={`${p} days`} selected={days === p} onPress={() => setDays(p)} />)}
      </Row>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <View style={{ gap: 16 }}>
            <AgencyCard>
              <Text variant="h3" color={c.text}>Earnings & commission</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 36 }} color={c.primary}>{rs(data.totals.commission_minor)}</Text>
              <Text variant="caption" color={c.textMuted}>Commission paid to you in the last {data.days_count} days</Text>
              {/* Daily bar chart of what the agency's hosts earned from gifts. */}
              <View accessible accessibilityLabel={`Host earnings chart, ${data.days_count} days`} style={{ height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: data.days.length > 40 ? 1 : 3, marginTop: 6 }}>
                {data.days.map((d, i) => (
                  <View key={d.day} style={{ flex: 1, height: Math.max(3, (Number(d.host_beans) / max) * 110), borderRadius: 3,
                    backgroundColor: i === data.days.length - 1 ? c.primary : `${c.primary}59` }} />
                ))}
              </View>
              <StatRow items={[['Host earnings', compactNumber(data.totals.host_beans)], ['Host cash-outs', compactNumber(data.totals.cashout_beans)]]} />
            </AgencyCard>
            <AgencyCard>
              <Text variant="h3" color={c.text}>Host data</Text>
              <DataLine label="New hosts" value={String(data.hosts.new)} />
              <DataLine label="Hosts with income" value={String(data.hosts.earning)} />
              <DataLine label="Live time" value={`${hours}h ${mins}m`} />
              <DataLine label="In review" value={String(inReview)} />
            </AgencyCard>
          </View>
        )}
      </StateView>
    </View>
  );
}

function DataLine({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text color={c.textMuted}>{label}</Text>
      <Text variant="label" color={c.text}>{value}</Text>
    </Row>
  );
}

/** Coral ring with the agency's share of a host cash-out (e.g. 4%). */
function CommissionRing({ pct }: { pct: number | null }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={pct != null ? `Commission ${pct}% of host cash-outs` : 'Commission'} style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', inset: 0, borderRadius: 56, borderWidth: 8, borderColor: `${c.primary}26` }} />
      <View style={{ position: 'absolute', inset: 0, borderRadius: 56, borderWidth: 8, borderColor: 'transparent', borderTopColor: c.primary, borderRightColor: c.primary, transform: [{ rotate: '-20deg' }] }} />
      <Text style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 32 }} color={c.text}>{pct != null ? `${pct}%` : '—'}</Text>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11 }} color={c.primary}>commission</Text>
    </View>
  );
}

/** Frosted glass card over the coral ambient backdrop, matching the admin console (owner, 17 Dec 2026). */
function AgencyCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <GlassPanel radius={20} style={[{ gap: 14, padding: 16 }, style]}>{children}</GlassPanel>;
}

function StatRow({ items }: { items: [string, string][] }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {items.map(([label, value], i) => (
        <View key={label} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
          {i > 0 && <View style={{ width: 1, height: 36, backgroundColor: c.border }} />}
          <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 19 }} color={c.text} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text variant="caption" color={c.textMuted} numberOfLines={1}>{label}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function Tool({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} scaleTo={0.94} style={{ width: '25%', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: `${c.primary}45`, backgroundColor: `${c.primary}14` }}>
        <Ionicons name={icon} size={23} color={c.primary} />
      </View>
      <Text variant="caption" color={c.textMuted} numberOfLines={1}>{label}</Text>
    </PressScale>
  );
}

function StatusPill({ status }: { status: PortalApplication['status'] }) {
  const { c } = useTheme();
  const map = {
    approved: { label: 'Approved', color: c.success },
    in_review: { label: 'In review', color: c.warning },
    declined: { label: 'Declined', color: c.danger },
  } as const;
  const s = map[status];
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: s.color }}>
      <Text variant="caption" color={s.color}>{s.label}</Text>
    </View>
  );
}

function Empty({ icon, title, body }: { icon: 'people-outline' | 'document-text-outline'; title: string; body: string }) {
  const { c } = useTheme();
  return (
    <AgencyCard style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
      <Ionicons name={icon} size={32} color={c.primary} />
      <Text variant="h3" color={c.text}>{title}</Text>
      <Text color={c.textMuted} style={{ textAlign: 'center' }}>{body}</Text>
    </AgencyCard>
  );
}

type AgencyBalance = { balance: number; can_send: boolean; entries: (Omit<TransferEntry, 'after'> & { balance_after: number })[] };

/** Agency diamond balance: top-ups from the owner and sends to buyers' Zynalive IDs. */
function AgencyBalanceSection({ agencyId, active }: { agencyId: string; active: boolean }) {
  const supabase = useSupabase();
  const { data, error, loading, reload } = useFocusedAsync(
    () => rpc<AgencyBalance>(supabase, 'agency_balance', { p_agency: agencyId }), [agencyId], `agency-balance:${agencyId}`);
  if (loading && !data) return null;
  if (error || !data) return <Text variant="caption" muted>Couldn&apos;t load the agency balance.</Text>;
  return (
    <View style={{ gap: 14 }}>
      <DiamondBalanceCard label={`Agency ${U.spend} balance`} amount={data.balance}
        warning={active ? null : `The agency is suspended, so it can't send ${U.spend}.`} />
      {data.can_send && (
        <SendDiamondsCard
          available={data.balance}
          disabled={!active}
          send={async (userNumber, diamonds, key) => {
            const r = await rpc<{ diamonds: number; balance: number; recipient: string }>(supabase, 'agency_send_diamonds', {
              p_agency: agencyId, p_user_number: userNumber, p_diamonds: diamonds, p_idempotency_key: key,
            });
            return { diamonds: r.diamonds, recipient: r.recipient, left: r.balance };
          }}
          onSent={reload}
        />
      )}
      <TransferHistory entries={data.entries.map((e) => ({ ...e, after: e.balance_after }))} />
      <CommissionCard agencyId={agencyId} />
    </View>
  );
}

type AgencyCommission = { earned_minor: number; pending_minor: number; pkr_per_coin: number | null };

const rs = (minor: number) => `Rs ${(Number(minor) / 100).toLocaleString()}`;

/**
 * What the agency earns when its hosts withdraw (Rs 100 per 100,000 today). Once a host is paid, the
 * share lands in the agency owner's Earnings as beans, withdrawn like a host's.
 */
function CommissionCard({ agencyId }: { agencyId: string }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  const { data, error } = useFocusedAsync(
    () => rpc<AgencyCommission>(supabase, 'agency_commission', { p_agency: agencyId }), [agencyId], `agency-commission:${agencyId}`);
  if (error) return <Text variant="caption" muted>Couldn&apos;t load the commission.</Text>;
  if (!data) return null;
  return (
    <AgencyCard>
      <Text variant="h3">Host withdrawal commission</Text>
      <Text variant="caption" muted>
        {data.pkr_per_coin ? `Your agency earns Rs ${Math.round(data.pkr_per_coin * 100000).toLocaleString()} for every 100,000 ${U.earn} your hosts withdraw. It goes to the agency owner's Earnings as ${U.earn} once the host is paid.` : 'No commission is set right now.'}
      </Text>
      <Row style={{ justifyContent: 'space-between' }}><Text muted>Earned</Text><Text variant="label" color={c.success}>{rs(data.earned_minor)}</Text></Row>
      <Row style={{ justifyContent: 'space-between' }}><Text muted>Pending (hosts not paid yet)</Text><Text variant="label">{rs(data.pending_minor)}</Text></Row>
      <PressScale onPress={() => router.push('/earnings')} accessibilityRole="button" accessibilityLabel="Withdraw in Earnings"
        style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 40, borderRadius: 14, backgroundColor: c.violetSurface }}>
        <Ionicons name="cash-outline" size={16} color={c.primary} />
        <Text variant="label" color={c.primary}>Withdraw in Earnings</Text>
      </PressScale>
    </AgencyCard>
  );
}
