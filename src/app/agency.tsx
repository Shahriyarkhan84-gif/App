import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { brand, U } from '@/lib/brand';
import { FadeIn, Pop, PressScale } from '@/components/Motion';
import { DiamondBalanceCard, SendDiamondsCard, TransferHistory, type TransferEntry } from '@/components/DiamondTransfer';
import { PortalNoAccess } from '@/components/PortalNoAccess';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffSecurityCard, StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Bean, Card, compactNumber, HostBadge, type IconName, Row, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { errorCode } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { portalsInApp } from '@/lib/portals';
import { useSupabase } from '@/lib/supabase';
import { fonts, ForceDark, useTheme } from '@/lib/theme';
import { shareMessage } from '@/lib/share';

type PortalHost = {
  user_id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number | null;
  verification_status: string; status: string; live: boolean | null; earnings_lifetime: number | null;
};
type PortalApplication = { id: string; full_name: string; user_number: number | null; status: 'approved' | 'in_review' | 'declined'; created_at: string; phone: string | null };
type Portal = {
  agency: { id: string; name: string; code: string; status: string };
  role: 'admin' | 'manager' | 'agent';
  stats: { hosts: number; verified: number; live_now: number; in_review: number; earnings_lifetime: number | null };
  hosts: PortalHost[];
  applications: PortalApplication[];
};

const TABS = ['Make Money', 'Manage', 'Data'] as const;
type Tab = (typeof TABS)[number];

/** AG6 "Midnight gold" (owner's pick, 21 Nov 2026): black page, gold outlines and buttons. */
const GOLD = '#FBBF24';
const GOLD_LINE = 'rgba(251,191,36,0.22)';
const CARD_BG = '#16161A';
const MUTED = '#9CA3AF';

/** Agency center: commission ring, Make Money / Manage / Data tabs, the 4-digit code, hosts and applications. */
export default function AgencyPortalScreen() {
  return <StaffTwoStepGate portal="agency portal"><AgencyPortal /></StaffTwoStepGate>;
}

function AgencyPortal() {
  // The phone app links out: the portal has its own web address (agency.<site>).
  return portalsInApp ? <ForceDark.Provider value><AgencyPortalScreenInner /></ForceDark.Provider> : <PortalOnWeb portal="agency" />;
}

function AgencyPortalScreenInner() {
  const supabase = useSupabase();
  const offline = useOffline();
  const [tab, setTab] = useState<Tab>('Make Money');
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

  const shareCode = (p: Portal) =>
    shareMessage(`Join ${p.agency.name} on ${brand.name}! When you verify for hosting, enter agency code ${p.agency.code}.`);
  // Reseller link: customers pay by card for any ID on the website; those sales carry the agency.
  const rechargeLink = (p: Portal) => `${brand.website.replace(/\/$/, '')}/recharge?a=${encodeURIComponent(p.agency.code)}`;
  const shareLink = (p: Portal) => shareMessage(`Recharge ${brand.name} ${U.spend} with ${p.agency.name}: ${rechargeLink(p)}`);
  const active = data?.agency.status === 'active';

  return (
    <View style={{ flex: 1, backgroundColor: '#0A0A0C' }}>
      <Stack.Screen options={{ title: 'Agency center', headerStyle: { backgroundColor: '#0A0A0C' }, headerTintColor: '#FFFFFF', headerShadowVisible: false }} />
      <LinearGradient colors={['#0A0A0C', '#111827']} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
          {data && (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
              {/* Only while the password or two-step is missing; hidden once the account is secured (owner, 21 Nov 2026). */}
              <StaffSecurityCard role="Agency" hideWhenSecured />
              <FadeIn style={{ alignItems: 'center', gap: 6 }}>
                <CommissionRing pct={stats.data?.rate_pct ?? null} />
                <Text variant="h1" color="#FFFFFF" style={{ textAlign: 'center' }}>{data.agency.name}</Text>
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2 }} color={GOLD}>
                  {(data.role === 'admin' ? 'Owner' : data.role === 'manager' ? 'Manager' : 'Agent').toUpperCase()}  ·  CODE {data.agency.code}
                </Text>
                {!active && <Text variant="caption" color="#F87171">Suspended</Text>}
              </FadeIn>

              <View accessibilityRole="tablist" style={{ flexDirection: 'row' }}>
                {TABS.map((t) => (
                  <PressScale key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}
                    style={{ flex: 1, alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                    <Text style={{ fontFamily: tab === t ? fonts.bold : fonts.medium, fontSize: 15 }} color={tab === t ? GOLD : MUTED}>{t}</Text>
                    <View style={{ width: 40, height: 3, borderRadius: 2, backgroundColor: tab === t ? GOLD : 'transparent' }} />
                  </PressScale>
                ))}
              </View>

              {tab === 'Make Money' && (
                <>
                  {money && (
                    <GoldCard>
                      <StatRow items={[
                        ['Hosts today', stats.data ? compactNumber(stats.data.totals.today_host_beans) : '—'],
                        ['Commission 30d', stats.data ? rs(stats.data.totals.commission_minor) : '—'],
                        ['Host earnings', data.stats.earnings_lifetime != null ? compactNumber(data.stats.earnings_lifetime) : '—'],
                      ]} />
                      {data.role === 'admin' && <GoldButton label="Withdraw" onPress={() => router.push('/earnings')} />}
                    </GoldCard>
                  )}
                  <GoldCard>
                    <Text variant="h3" color="#FFFFFF">Earning tools</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
                      {active && <Tool icon="person-add-outline" label="Add host" onPress={() => void shareCode(data)} />}
                      {active && <Tool icon="share-social-outline" label="Share code" onPress={() => void shareCode(data)} />}
                      {money && <Tool icon="diamond-outline" label="Diamonds" onPress={() => setTab('Manage')} />}
                      {active && <Tool icon="link-outline" label="Recharge" onPress={() => void shareLink(data)} />}
                      {data.role === 'admin' && <Tool icon="wallet-outline" label="Withdraw" onPress={() => router.push('/earnings')} />}
                      <Tool icon="headset-outline" label="Support" onPress={() => router.push('/support')} />
                    </View>
                  </GoldCard>
                  <GoldCard>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text variant="label" color="#FFFFFF">Your agency code</Text>
                      <Row gap={4}><Ionicons name="lock-closed" size={12} color={GOLD} /><Text variant="caption" color={GOLD}>Permanent</Text></Row>
                    </Row>
                    <View accessible accessibilityLabel={`Agency code ${data.agency.code.split('').join(' ')}`} style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
                      {data.agency.code.split('').map((d, i) => (
                        <Pop key={`${i}-${d}`} delay={200 + i * 90} from={0.5}>
                          <View style={{ width: 58, height: 68, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(251,191,36,0.45)', backgroundColor: 'rgba(251,191,36,0.08)', alignItems: 'center', justifyContent: 'center' }}>
                            <Text variant="display" selectable color={GOLD} style={{ fontSize: 36, lineHeight: 44 }}>{d}</Text>
                          </View>
                        </Pop>
                      ))}
                    </View>
                    <Text variant="bodySmall" color={MUTED}>New hosts enter this code in “Verify with Didit”. Once they pass, they join your agency automatically.</Text>
                  </GoldCard>
                  {active && (
                    <GoldCard>
                      <Row style={{ justifyContent: 'space-between' }}>
                        <Text variant="label" color="#FFFFFF">Recharge link</Text>
                        <Ionicons name="link-outline" size={18} color={GOLD} />
                      </Row>
                      <Text variant="bodySmall" selectable color={GOLD}>{rechargeLink(data)}</Text>
                      <Text variant="caption" color={MUTED}>Send this to your customers. They pay by card for any {brand.name} ID, and every sale through it counts for your agency.</Text>
                    </GoldCard>
                  )}
                </>
              )}

              {tab === 'Manage' && (
                <>
                  <GoldCard>
                    <StatRow items={[['My hosts', String(data.stats.hosts)], ['Live now', String(data.stats.live_now)], ['To review', String(data.stats.in_review)]]} />
                  </GoldCard>
                  <Row gap={8}>
                    {(['Hosts', 'Applications'] as const).map((t) => <GoldChip key={t} label={t === 'Applications' && data.stats.in_review ? `${t} · ${data.stats.in_review}` : t} selected={list === t} onPress={() => setList(t)} />)}
                  </Row>
                  {list === 'Hosts' && (data.hosts.length === 0 ? (
                    <Empty icon="people-outline" title="No hosts yet" body="Share your agency code with new hosts to get started." />
                  ) : (
                    <GoldCard style={{ gap: 0, paddingVertical: 4 }}>
                      {data.hosts.map((h, i) => (
                        <PressScale key={h.user_id} scaleTo={0.98} onPress={() => router.push({ pathname: '/user/[id]', params: { id: h.user_id } })} accessibilityRole="button"
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: i === data.hosts.length - 1 ? 0 : 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
                          <Text style={{ fontFamily: fonts.bold, fontSize: 16, width: 18 }} color={i === 0 ? GOLD : '#6B7280'}>{i + 1}</Text>
                          <Avatar uri={h.avatar_url} name={h.display_name ?? h.username} size={42} ring={h.live ? GOLD : undefined} />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Row gap={6}>
                              <Text variant="label" color="#FFFFFF" numberOfLines={1} style={{ flexShrink: 1 }}>{h.display_name ?? h.username ?? 'Host'}</Text>
                              {h.verification_status === 'approved' && <HostBadge small />}
                            </Row>
                            <Text variant="caption" color={h.live ? GOLD : MUTED}>ID {h.user_number ?? '—'}{h.live ? ' · Live now' : ''}{h.status !== 'active' ? ' · Suspended' : ''}</Text>
                          </View>
                          {h.earnings_lifetime != null && (
                            <Row gap={4}><Bean size={14} /><Text variant="label" color="#FFFFFF">{compactNumber(h.earnings_lifetime)}</Text></Row>
                          )}
                        </PressScale>
                      ))}
                    </GoldCard>
                  ))}
                  {list === 'Applications' && (data.applications.length === 0 ? (
                    <Empty icon="document-text-outline" title="No applications yet" body="Applications that use your code appear here." />
                  ) : (
                    <GoldCard style={{ gap: 0, paddingVertical: 4 }}>
                      {data.applications.map((a, i) => (
                        <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: i === data.applications.length - 1 ? 0 : 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text variant="label" color="#FFFFFF" numberOfLines={1}>{a.full_name}</Text>
                            <Text variant="caption" color={MUTED}>
                              ID {a.user_number ?? '—'}{a.phone ? ` · ${a.phone}` : ''} · {new Date(a.created_at).toLocaleDateString()}
                            </Text>
                          </View>
                          <StatusPill status={a.status} />
                        </View>
                      ))}
                    </GoldCard>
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
      </SafeAreaView>
    </View>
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
        {PERIODS.map((p) => <GoldChip key={p} label={`${p} days`} selected={days === p} onPress={() => setDays(p)} />)}
      </Row>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <View style={{ gap: 16 }}>
            <GoldCard>
              <Text variant="h3" color="#FFFFFF">Earnings & commission</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 36 }} color={GOLD}>{rs(data.totals.commission_minor)}</Text>
              <Text variant="caption" color={MUTED}>Commission paid to you in the last {data.days_count} days</Text>
              {/* Daily bar chart of what the agency's hosts earned from gifts. */}
              <View accessible accessibilityLabel={`Host earnings chart, ${data.days_count} days`} style={{ height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: data.days.length > 40 ? 1 : 3, marginTop: 6 }}>
                {data.days.map((d, i) => (
                  <View key={d.day} style={{ flex: 1, height: Math.max(3, (Number(d.host_beans) / max) * 110), borderRadius: 3,
                    backgroundColor: i === data.days.length - 1 ? GOLD : 'rgba(251,191,36,0.35)' }} />
                ))}
              </View>
              <StatRow items={[['Host earnings', compactNumber(data.totals.host_beans)], ['Host cash-outs', compactNumber(data.totals.cashout_beans)]]} />
            </GoldCard>
            <GoldCard>
              <Text variant="h3" color="#FFFFFF">Host data</Text>
              <DataLine label="New hosts" value={String(data.hosts.new)} />
              <DataLine label="Hosts with income" value={String(data.hosts.earning)} />
              <DataLine label="Live time" value={`${hours}h ${mins}m`} />
              <DataLine label="In review" value={String(inReview)} />
            </GoldCard>
          </View>
        )}
      </StateView>
    </View>
  );
}

function DataLine({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text color="#D1D5DB">{label}</Text>
      <Text variant="label" color="#FFFFFF">{value}</Text>
    </Row>
  );
}

/** Gold ring with the agency's share of a host cash-out (e.g. 4%). */
function CommissionRing({ pct }: { pct: number | null }) {
  return (
    <View accessible accessibilityLabel={pct != null ? `Commission ${pct}% of host cash-outs` : 'Commission'} style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', inset: 0, borderRadius: 56, borderWidth: 8, borderColor: 'rgba(251,191,36,0.15)' }} />
      <View style={{ position: 'absolute', inset: 0, borderRadius: 56, borderWidth: 8, borderColor: 'transparent', borderTopColor: GOLD, borderRightColor: GOLD, transform: [{ rotate: '-20deg' }] }} />
      <Text style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 32 }} color="#FFFFFF">{pct != null ? `${pct}%` : '—'}</Text>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11 }} color={GOLD}>commission</Text>
    </View>
  );
}

function GoldCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ gap: 14, padding: 16, borderRadius: 20, backgroundColor: CARD_BG, borderWidth: 1, borderColor: GOLD_LINE }, style]}>{children}</View>;
}

function GoldButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <LinearGradient colors={['#FDE68A', '#F59E0B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16 }} color="#1C1917">{label}</Text>
      </LinearGradient>
    </PressScale>
  );
}

function StatRow({ items }: { items: [string, string][] }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {items.map(([label, value], i) => (
        <View key={label} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
          {i > 0 && <View style={{ width: 1, height: 36, backgroundColor: 'rgba(255,255,255,0.12)' }} />}
          <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 19 }} color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text variant="caption" color={MUTED} numberOfLines={1}>{label}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function GoldChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}
      style={{ paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: 18, borderWidth: 1,
        borderColor: selected ? GOLD : 'rgba(255,255,255,0.14)', backgroundColor: selected ? 'rgba(251,191,36,0.14)' : 'transparent' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 13 }} color={selected ? GOLD : MUTED}>{label}</Text>
    </PressScale>
  );
}

function Tool({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} scaleTo={0.94} style={{ width: '25%', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(251,191,36,0.45)', backgroundColor: 'rgba(251,191,36,0.08)' }}>
        <Ionicons name={icon} size={23} color={GOLD} />
      </View>
      <Text variant="caption" color="#E5E7EB" numberOfLines={1}>{label}</Text>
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
    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: s.color }}>
      <Text variant="caption" color={s.color}>{s.label}</Text>
    </View>
  );
}

function Empty({ icon, title, body }: { icon: 'people-outline' | 'document-text-outline'; title: string; body: string }) {
  return (
    <GoldCard style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
      <Ionicons name={icon} size={32} color={GOLD} />
      <Text variant="h3" color="#FFFFFF">{title}</Text>
      <Text color={MUTED} style={{ textAlign: 'center' }}>{body}</Text>
    </GoldCard>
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
    <Card style={{ gap: 8 }}>
      <Text variant="h3">Host withdrawal commission</Text>
      <Text variant="caption" muted>
        {data.pkr_per_coin ? `Your agency earns Rs ${Math.round(data.pkr_per_coin * 100000).toLocaleString()} for every 100,000 ${U.earn} your hosts withdraw. It goes to the agency owner's Earnings as ${U.earn} once the host is paid.` : 'No commission is set right now.'}
      </Text>
      <Row style={{ justifyContent: 'space-between' }}><Text muted>Earned</Text><Text variant="label" color={c.success}>{rs(data.earned_minor)}</Text></Row>
      <Row style={{ justifyContent: 'space-between' }}><Text muted>Pending (hosts not paid yet)</Text><Text variant="label">{rs(data.pending_minor)}</Text></Row>
      <PressScale onPress={() => router.push('/earnings')} accessibilityRole="button" accessibilityLabel="Withdraw in Earnings"
        style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 40, borderRadius: 6, backgroundColor: c.violetSurface }}>
        <Ionicons name="cash-outline" size={16} color={c.primary} />
        <Text variant="label" color={c.primary}>Withdraw in Earnings</Text>
      </PressScale>
    </Card>
  );
}
