import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { brand, U } from '@/lib/brand';
import { FadeIn, Pop, PressScale } from '@/components/Motion';
import { DiamondBalanceCard, SendDiamondsCard, TransferHistory, type TransferEntry } from '@/components/DiamondTransfer';
import { PortalNoAccess } from '@/components/PortalNoAccess';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffSecurityCard, StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { resolveState, StateView } from '@/components/StateView';
import { AgencyOwnerBadge, Avatar, Bean, Card, Chip, Coin, compactNumber, HostBadge, type IconName, Row, Screen, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { errorCode } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { portalsInApp } from '@/lib/portals';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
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

const TABS = ['Hosts', 'Applications'] as const;

/** Agency portal: the agency's 4-digit code (hosts type it when verifying), its hosts and their applications. */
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
  const [tab, setTab] = useState<(typeof TABS)[number]>('Hosts');
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<Portal>(supabase, 'agency_portal', {}), [], 'agency');

  if (error && errorCode(error) === 'not_agency_member') {
    return <PortalNoAccess title="No agency yet" body={`The agency portal is for agency owners and staff. Ask ${brand.name} to set up your agency.`} />;
  }

  const shareCode = (p: Portal) =>
    shareMessage(`Join ${p.agency.name} on ${brand.name}! When you verify for hosting, enter agency code ${p.agency.code}.`);
  // Reseller link: customers pay by card for any ID on the website; those sales carry the agency.
  const rechargeLink = (p: Portal) => `${brand.website.replace(/\/$/, '')}/recharge?a=${encodeURIComponent(p.agency.code)}`;

  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32, maxWidth: 900, width: '100%', alignSelf: 'center' }}>
            <StaffSecurityCard role="Agency" />
            <FadeIn style={{ gap: 4 }}>
              <Text variant="h1">{data.agency.name}</Text>
              <Row gap={8}>
                {data.role === 'admin' ? <AgencyOwnerBadge /> : <Text muted>{data.role === 'manager' ? 'Manager' : 'Agent'}</Text>}
                {data.agency.status !== 'active' && <Text muted>Suspended</Text>}
              </Row>
            </FadeIn>

            <FadeIn delay={60}>
              {/* Aurora dark: the code on a warm amber-to-violet card, white digits. */}
              <LinearGradient colors={['#B45309', '#9A3412', '#1E40AF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ gap: 12, padding: 18, borderRadius: 24 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="label" color="#FFFFFF">Your agency code</Text>
                  <Row gap={4}><Ionicons name="lock-closed" size={12} color="#FFFFFF" /><Text variant="caption" color="#FFFFFF">Permanent</Text></Row>
                </Row>
                <View accessible accessibilityLabel={`Agency code ${data.agency.code.split('').join(' ')}`} style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
                  {data.agency.code.split('').map((d, i) => (
                    <Pop key={`${i}-${d}`} delay={200 + i * 90} from={0.5}>
                      <View style={{ width: 58, height: 68, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
                        <Text variant="display" selectable color="#FFFFFF" style={{ fontSize: 36, lineHeight: 44 }}>{d}</Text>
                      </View>
                    </Pop>
                  ))}
                </View>
                <Text variant="bodySmall" color="#FFFFFF" style={{ opacity: 0.92 }}>New hosts enter this code in “Verify with Didit”. Once they pass, they join your agency automatically. This code is yours for good — it never changes.</Text>
                {data.agency.status === 'active' && (
                  <PressScale onPress={() => void shareCode(data)} accessibilityRole="button" accessibilityLabel="Share code"
                    style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 40, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.22)' }}>
                    <Ionicons name="share-social-outline" size={16} color="#FFFFFF" />
                    <Text variant="label" color="#FFFFFF">Share code</Text>
                  </PressScale>
                )}
              </LinearGradient>
            </FadeIn>

            {/* Quick actions (Figma "Agency owner · My agency"). */}
            <FadeIn delay={80} style={{ flexDirection: 'row', gap: 8 }}>
              <QuickTile icon="checkbox-outline" label={data.stats.in_review ? `Approve · ${data.stats.in_review}` : 'Approve'} highlight={data.stats.in_review > 0} onPress={() => setTab('Applications')} />
              <QuickTile icon="people-outline" label="Hosts" onPress={() => setTab('Hosts')} />
              {data.role === 'admin' && <QuickTile icon="wallet-outline" label="Withdraw" onPress={() => router.push('/earnings')} />}
              {data.agency.status === 'active' && <QuickTile icon="share-outline" label="Share" onPress={() => void shareCode(data)} />}
            </FadeIn>

            {/* Diamond balance the agency bought from the owner; admins and managers send it to buyers. */}
            {(data.role === 'admin' || data.role === 'manager') && <AgencyBalanceSection agencyId={data.agency.id} active={data.agency.status === 'active'} />}

            {data.agency.status === 'active' && (
              <FadeIn delay={90}>
                <Card style={{ gap: 10 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="label">Recharge link</Text>
                    <Ionicons name="link-outline" size={18} color={c.primary} />
                  </Row>
                  <Text variant="bodySmall" selectable color={c.primary}>{rechargeLink(data)}</Text>
                  <Text variant="caption" muted>Send this to your customers. They pay by card for any {brand.name} ID, and every sale through it counts for your agency.</Text>
                  <PressScale onPress={() => void shareMessage(`Recharge ${brand.name} ${U.spend} with ${data.agency.name}: ${rechargeLink(data)}`)}
                    accessibilityRole="button" accessibilityLabel="Share recharge link"
                    style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 40, borderRadius: 6, backgroundColor: c.violetSurface }}>
                    <Ionicons name="share-social-outline" size={16} color={c.primary} />
                    <Text variant="label" color={c.primary}>Share link</Text>
                  </PressScale>
                </Card>
              </FadeIn>
            )}

            <FadeIn delay={120} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              <Stat label="Hosts" value={data.stats.hosts} />
              <Stat label="Verified" value={data.stats.verified} />
              <Stat label="Live now" value={data.stats.live_now} color={c.primary} />
              <Stat label="In review" value={data.stats.in_review} />
              {data.stats.earnings_lifetime != null && <Stat label={`Host earnings (${U.earn})`} value={data.stats.earnings_lifetime} bean />}
            </FadeIn>

            <Row gap={8}>
              {TABS.map((t) => <Chip key={t} label={t} selected={tab === t} onPress={() => setTab(t)} />)}
            </Row>

            {tab === 'Hosts' && (data.hosts.length === 0 ? (
              <Empty icon="people-outline" title="No hosts yet" body="Share your agency code with new hosts to get started." />
            ) : (
              <Card style={{ gap: 0, paddingVertical: 4 }}>
                {data.hosts.map((h, i) => (
                  <PressScale key={h.user_id} scaleTo={0.98} onPress={() => router.push({ pathname: '/user/[id]', params: { id: h.user_id } })} accessibilityRole="button"
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: i === data.hosts.length - 1 ? 0 : 1, borderBottomColor: c.divider }}>
                    <Avatar uri={h.avatar_url} name={h.display_name ?? h.username} size={44} ring={h.live ? c.primary : undefined} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Row gap={6}>
                        <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>{h.display_name ?? h.username ?? 'Host'}</Text>
                        {h.verification_status === 'approved' && <HostBadge small />}
                      </Row>
                      <Text variant="caption" muted>ID {h.user_number ?? '—'}{h.live ? ' · Live now' : ''}{h.status !== 'active' ? ' · Suspended' : ''}</Text>
                    </View>
                    {h.earnings_lifetime != null && (
                      <Row gap={4}><Coin size={14} /><Text variant="label">{compactNumber(h.earnings_lifetime)}</Text></Row>
                    )}
                  </PressScale>
                ))}
              </Card>
            ))}

            {tab === 'Applications' && (data.applications.length === 0 ? (
              <Empty icon="document-text-outline" title="No applications yet" body="Applications that use your code appear here." />
            ) : (
              <Card style={{ gap: 0, paddingVertical: 4 }}>
                {data.applications.map((a, i) => (
                  <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: i === data.applications.length - 1 ? 0 : 1, borderBottomColor: c.divider }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="label" numberOfLines={1}>{a.full_name}</Text>
                      <Text variant="caption" muted>
                        ID {a.user_number ?? '—'}{a.phone ? ` · ${a.phone}` : ''} · {new Date(a.created_at).toLocaleDateString()}
                      </Text>
                    </View>
                    <StatusPill status={a.status} />
                  </View>
                ))}
              </Card>
            ))}
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}

function Stat({ label, value, color, bean }: { label: string; value: number; color?: string; bean?: boolean }) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: '45%', gap: 4 }}>
      <Row gap={6}>
        {bean && <Bean size={18} />}
        <Text variant="h2" color={color}>{compactNumber(value)}</Text>
      </Row>
      <Text variant="caption" muted>{label}</Text>
    </Card>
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
  const { c } = useTheme();
  return (
    <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
      <Ionicons name={icon} size={32} color={c.textMuted} />
      <Text variant="h3">{title}</Text>
      <Text muted style={{ textAlign: 'center' }}>{body}</Text>
    </Card>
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


const AURORA = ['#2563EB', '#338CFF', '#1AD1EB'] as const;

function QuickTile({ icon, label, onPress, highlight }: { icon: IconName; label: string; onPress: () => void; highlight?: boolean }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} scaleTo={0.95}
      style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: 18, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
      {highlight ? (
        <LinearGradient colors={AURORA} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={20} color="#FFFFFF" />
        </LinearGradient>
      ) : (
        <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: c.violetSurface }}>
          <Ionicons name={icon} size={20} color={c.text} />
        </View>
      )}
      <Text variant="caption" numberOfLines={1}>{label}</Text>
    </PressScale>
  );
}
