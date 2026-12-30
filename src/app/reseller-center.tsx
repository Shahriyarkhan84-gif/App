import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';

import { AdminBackdrop, AdminSidebar, KpiChipRow, KpiStrip, type NavGroup } from '@/components/admin/Dashboard';
import { ConsoleTopNav } from '@/components/admin/ConsoleTopNav';
import { DiamondBalanceCard, SendDiamondsCard, TransferHistory } from '@/components/DiamondTransfer';
import { PortalNoAccess } from '@/components/PortalNoAccess';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffSecurityCard, StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { resolveState, StateView } from '@/components/StateView';
import { TransferSlip } from '@/components/TransferSlip';
import { Screen, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { U } from '@/lib/brand';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { portalsInApp } from '@/lib/portals';
import { useProfile } from '@/lib/profile';
import { newestEntryId, newSentEntry, type SlipEntry } from '@/lib/slip';
import { sentSummary, type StockEntry } from '@/lib/resellerDashboard';
import { useSupabase } from '@/lib/supabase';
import { displayName } from '@/lib/types';

type Stock = { stock: number; active: boolean; entries: StockEntry[] } | null;

/** Wide (web) sidebar for the reseller console, matching the architecture-doc's "Diamond distribution"
 * list (owner, 18 Dec 2026). The screen below is one page (stock, send form, history) — "Dashboard" is
 * the only item with a real section behind it.
 *
 * Fixed (owner's bug list, 28 Dec 2026, item 9): the doc's other five items used to be listed here
 * too, disabled with an empty `sections` (showing a "Not built yet" alert on tap) — on the wide
 * screen that read as 5 of 6 menu items being broken rather than simply not built yet. Hidden here
 * until each has a real screen; add it back with its sections once it does. */
const RESELLER_NAV: NavGroup[] = [{ title: 'Diamond distribution', items: [
  { name: 'Dashboard', icon: 'home-outline', sections: ['main'] },
] }];

/**
 * Reseller center: an official reseller's diamond stock (bought from the owner) and a form to send
 * diamonds to a buyer's Zynalive ID after the buyer pays them. The server checks everything again:
 * only active resellers, never more than the stock, and one send per request even if retried.
 */
export default function ResellerCenterScreen() {
  return <StaffTwoStepGate portal="reseller center"><ResellerCenter /></StaffTwoStepGate>;
}

function ResellerCenter() {
  // The phone app links out: the portal has its own web address (reseller.<site>).
  return portalsInApp ? <ResellerCenterScreenInner /> : <PortalOnWeb portal="reseller" />;
}

function ResellerCenterScreenInner() {
  const supabase = useSupabase();
  const offline = useOffline();
  const wide = useWindowDimensions().width >= 900;
  const { profile } = useProfile();
  const [slip, setSlip] = useState<SlipEntry | null>(null);
  // After a send: the id of the newest transfer we already had, so the slip waits for the new one
  // (the list still shows the old entries while it reloads).
  const [slipAfter, setSlipAfter] = useState<number | null>(null);
  const stock = useFocusedAsync(async () => {
    const { data, error } = await supabase.rpc('my_reseller_stock');
    if (error) throw error;
    return (data ?? null) as Stock;
  }, []);
  const { data, error, loading, reload, loadedAt } = stock;

  // Right after a send: once the list has the new transfer (newer than anything we had), show its slip.
  useEffect(() => {
    if (slipAfter === null || !data) return;
    const fresh = newSentEntry(data.entries, slipAfter);
    if (!fresh) return;
    const t = setTimeout(() => { setSlipAfter(null); setSlip(fresh); }, 0);
    return () => clearTimeout(t);
  }, [slipAfter, data]);

  if (!loading && !error && data === null) {
    return (
      <PortalNoAccess edges={['bottom']} title="For official resellers" body={`Only official resellers can send ${U.spend}. Contact support to become one.`} />
    );
  }

  return (
    <Screen edges={['bottom']} style={wide ? { flex: 1 } : undefined}>
      {/* Wide (web) gets ConsoleTopNav instead; the native header stays for the phone app (owner, 18 Dec 2026). */}
      <Stack.Screen options={{ title: 'Reseller center', headerShown: !wide }} />
      <AdminBackdrop role="reseller" />
      {wide && <ConsoleTopNav title="Reseller console · reseller.zynalive.com" />}
      <View style={wide ? { flex: 1, flexDirection: 'row' } : { flex: 1 }}>
        {wide && <AdminSidebar section="main" groups={RESELLER_NAV} counts={null} onSelect={() => {}} />}
        <View style={{ flex: 1 }}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, loadedAt })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
            <StaffSecurityCard role="Reseller" />
            {/* Option B's KPI strip (owner picked 18 Dec 2026, all four consoles) — "sent" figures come
                from this same stock's history below, not a new query. There's no approval queue or
                health check here, so the history list itself (further down) plays the "needs your
                attention" role and there's no segmented tabs, just the KPI row — reseller's mobile
                option uses the stock number itself as the hero/primary content (already the
                DiamondBalanceCard below). Phones get a horizontal-scroll chip row instead of the
                wide strip (owner, 18 Dec 2026). */}
            {(() => { const sent = sentSummary(data.entries); const items = [
              { label: 'Stock', value: data.stock.toLocaleString() },
              { label: 'Sent today', value: sent.today.toLocaleString() },
              { label: 'Sent this week', value: sent.week.toLocaleString() },
            ]; return wide ? <KpiStrip items={items} role="reseller" /> : <KpiChipRow items={items} role="reseller" />; })()}
            <DiamondBalanceCard label="Your stock" amount={data.stock} warning={data.active ? null : `Your reseller listing is paused. Contact support to send ${U.spend}.`} />
            {/* Owner's bug list, 28 Dec 2026, item 10: the send form always held back 5,000 {U.spend}
                with no explanation why they weren't sendable. */}
            <Text variant="caption" muted>5,000 {U.spend} are always kept in reserve and can&rsquo;t be sent out.</Text>
            <SendDiamondsCard
              available={Math.max(0, data.stock - 5000)}
              disabled={!data.active}
              send={async (userNumber, diamonds, key) => {
                const r = await rpc<{ diamonds: number; stock: number; recipient: string }>(supabase, 'reseller_send_diamonds', {
                  p_user_number: userNumber, p_diamonds: diamonds, p_idempotency_key: key,
                });
                return { diamonds: r.diamonds, recipient: r.recipient, left: r.stock };
              }}
              onSent={() => { setSlipAfter(newestEntryId(data.entries)); reload(); }}
            />
            <TransferHistory entries={data.entries.map((e) => ({ ...e, after: e.stock_after }))} empty="No stock movements yet." onSlip={setSlip} />
          </ScrollView>
        )}
      </StateView>
        </View>
      </View>
      <TransferSlip entry={slip} sender={{ name: profile ? displayName(profile) : 'Reseller', number: profile?.user_number ?? 0 }} onClose={() => setSlip(null)} />
    </Screen>
  );
}
