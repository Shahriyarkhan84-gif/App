import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Button, Card, Coin, Input, Row, Screen, Text } from '@/components/ui';
import { Alert, confirmAction } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { U, units } from '@/lib/brand';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

type Entry = { id: number; delta: number; kind: 'stock_added' | 'stock_removed' | 'sent'; stock_after: number; recipient_number: number | null; recipient_name: string | null; created_at: string };
type Stock = { stock: number; active: boolean; entries: Entry[] } | null;

/**
 * Reseller center: an official reseller's diamond stock (bought from the owner) and a form to send
 * diamonds to a buyer's Zynalive ID after the buyer pays them. The server checks everything again:
 * only active resellers, never more than the stock, and one send per request even if retried.
 */
export default function ResellerCenterScreen() {
  const supabase = useSupabase();
  const offline = useOffline();
  const { c } = useTheme();
  const [id, setId] = useState('');
  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);
  // One key per send attempt, so a retry after a dropped connection can't send twice.
  const [key, setKey] = useState(() => newKey());
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.rpc('my_reseller_stock');
    if (error) throw error;
    return (data ?? null) as Stock;
  }, []);

  const n = Number(amount);
  const tooMuch = !!data && n > data.stock;
  const valid = /^[1-9]\d{7}$/.test(id) && Number.isInteger(n) && n > 0 && !tooMuch;

  const send = () => confirmAction(
    'Send diamonds?',
    `${units(n)} to Zynalive ID ${id}. Only send after the buyer has paid you. This can't be undone.`,
    'Send',
    () => void (async () => {
      setSending(true);
      try {
        const r = await rpc<{ diamonds: number; stock: number; recipient: string }>(supabase, 'reseller_send_diamonds', {
          p_user_number: Number(id), p_diamonds: n, p_idempotency_key: key,
        });
        Alert.alert('Sent', `${units(r.diamonds)} sent to ${r.recipient}. Your stock: ${r.stock.toLocaleString()}.`);
        setId(''); setAmount(''); setKey(newKey());
        reload();
      } catch (e) {
        Alert.alert("Couldn't send", friendlyError(e));
      } finally {
        setSending(false);
      }
    })(),
  );

  if (!loading && !error && data === null) {
    return (
      <Screen edges={['bottom']}>
        <StateView state={{ kind: 'disabled', title: 'For official resellers', body: `Only official resellers can send ${U.spend}. Contact support to become one.` }} />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
            <Card style={{ gap: 6 }}>
              <Text variant="caption" muted>Your stock</Text>
              <Row gap={8}><Coin size={22} /><Text variant="display" accessibilityLiveRegion="polite">{data.stock.toLocaleString()}</Text></Row>
              {!data.active && <Text variant="caption" color={c.warning}>Your reseller listing is paused. Contact support to send {U.spend}.</Text>}
            </Card>

            <Card style={{ gap: 12 }}>
              <Text variant="h3">Send {U.spend}</Text>
              <Input label="Buyer's Zynalive ID" value={id} onChangeText={(t) => setId(t.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" placeholder="8-digit ID" />
              <Input label={U.Spend} value={amount} onChangeText={(t) => setAmount(t.replace(/\D/g, '').slice(0, 9))} keyboardType="number-pad" placeholder="e.g. 100000"
                error={tooMuch ? `You have ${data.stock.toLocaleString()} in stock` : undefined} />
              <Button title={`Send ${n > 0 ? units(n) : U.spend}`} onPress={send} loading={sending} disabled={!valid || offline || !data.active} />
              <Text variant="caption" muted>Check the buyer&apos;s ID with them and send only after their JazzCash or Easypaisa payment arrives.</Text>
            </Card>

            <Text variant="h3">History</Text>
            {data.entries.length === 0 && <Text muted>No stock movements yet.</Text>}
            {data.entries.map((e) => (
              <Row key={e.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.divider }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontWeight: '500' }}>
                    {e.kind === 'sent' ? `Sent to ${e.recipient_name ?? 'a user'}${e.recipient_number ? ` · ${e.recipient_number}` : ''}` : e.kind === 'stock_added' ? 'Stock bought' : 'Stock taken back'}
                  </Text>
                  <Text variant="caption" faint>{new Date(e.created_at).toLocaleString()} · stock {e.stock_after.toLocaleString()}</Text>
                </View>
                <Text variant="label" color={e.delta > 0 ? c.success : c.text}>{e.delta > 0 ? '+' : ''}{e.delta.toLocaleString()}</Text>
              </Row>
            ))}
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}

function newKey() {
  return `rs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
