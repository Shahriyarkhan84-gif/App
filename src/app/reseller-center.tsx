import { ScrollView } from 'react-native';

import { DiamondBalanceCard, SendDiamondsCard, TransferHistory, type TransferEntry } from '@/components/DiamondTransfer';
import { PortalNoAccess } from '@/components/PortalNoAccess';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { resolveState, StateView } from '@/components/StateView';
import { Screen } from '@/components/ui';
import { rpc } from '@/lib/api';
import { U } from '@/lib/brand';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { portalsInApp } from '@/lib/portals';
import { useSupabase } from '@/lib/supabase';

type Stock = { stock: number; active: boolean; entries: (Omit<TransferEntry, 'after'> & { stock_after: number })[] } | null;

/**
 * Reseller center: an official reseller's diamond stock (bought from the owner) and a form to send
 * diamonds to a buyer's Zynalive ID after the buyer pays them. The server checks everything again:
 * only active resellers, never more than the stock, and one send per request even if retried.
 */
export default function ResellerCenterScreen() {
  // The phone app links out: the portal has its own web address (reseller.<site>).
  return portalsInApp ? <ResellerCenterScreenInner /> : <PortalOnWeb portal="reseller" />;
}

function ResellerCenterScreenInner() {
  const supabase = useSupabase();
  const offline = useOffline();
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.rpc('my_reseller_stock');
    if (error) throw error;
    return (data ?? null) as Stock;
  }, []);

  if (!loading && !error && data === null) {
    return (
      <PortalNoAccess edges={['bottom']} title="For official resellers" body={`Only official resellers can send ${U.spend}. Contact support to become one.`} />
    );
  }

  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
            <DiamondBalanceCard label="Your stock" amount={data.stock} warning={data.active ? null : `Your reseller listing is paused. Contact support to send ${U.spend}.`} />
            <SendDiamondsCard
              available={data.stock}
              disabled={!data.active}
              send={async (userNumber, diamonds, key) => {
                const r = await rpc<{ diamonds: number; stock: number; recipient: string }>(supabase, 'reseller_send_diamonds', {
                  p_user_number: userNumber, p_diamonds: diamonds, p_idempotency_key: key,
                });
                return { diamonds: r.diamonds, recipient: r.recipient, left: r.stock };
              }}
              onSent={reload}
            />
            <TransferHistory entries={data.entries.map((e) => ({ ...e, after: e.stock_after }))} empty="No stock movements yet." />
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
