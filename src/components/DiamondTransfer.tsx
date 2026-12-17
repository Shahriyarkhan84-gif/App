import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, Coin, GlassPanel, Input, Row, Text } from './ui';
import { Alert, confirmAction } from '@/lib/alert';
import { U, units } from '@/lib/brand';
import { friendlyError } from '@/lib/errors';
import { useOffline } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';

export type TransferEntry = {
  id: number; delta: number; kind: string; after: number;
  recipient_number: number | null; recipient_name: string | null; created_at: string;
};

/** Big diamond balance on a glass card (agency balance, reseller stock). */
export function DiamondBalanceCard({ label, amount, warning }: { label: string; amount: number; warning?: string | null }) {
  const { c } = useTheme();
  return (
    <GlassPanel radius={20} style={{ gap: 6, padding: 16 }}>
      <Text variant="caption" muted>{label}</Text>
      <Row gap={8}><Coin size={22} /><Text variant="display" accessibilityLiveRegion="polite">{amount.toLocaleString()}</Text></Row>
      {warning ? <Text variant="caption" color={c.warning}>{warning}</Text> : null}
    </GlassPanel>
  );
}

/**
 * "Send diamonds to a buyer's Zynalive ID" form. `send` calls the server with an idempotency key that
 * stays the same until a send succeeds, so retrying after a dropped connection never sends twice.
 * The server checks the balance and permissions again.
 */
export function SendDiamondsCard({ available, disabled, send, onSent }: {
  available: number;
  disabled?: boolean;
  send: (userNumber: number, diamonds: number, key: string) => Promise<{ diamonds: number; recipient: string; left: number }>;
  onSent: () => void;
}) {
  const offline = useOffline();
  const [id, setId] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newKey);
  const n = Number(amount);
  const tooMuch = n > available;
  const valid = /^[1-9]\d{7}$/.test(id) && Number.isInteger(n) && n > 0 && !tooMuch;

  const go = () => confirmAction(
    `Send ${U.spend}?`,
    `${units(n)} to Zynalive ID ${id}. Only send after the buyer has paid. This can't be undone.`,
    'Send',
    () => void (async () => {
      setBusy(true);
      try {
        const r = await send(Number(id), n, key);
        Alert.alert('Sent', `${units(r.diamonds)} sent to ${r.recipient}. Left: ${r.left.toLocaleString()}.`);
        setId(''); setAmount(''); setKey(newKey());
        onSent();
      } catch (e) {
        Alert.alert("Couldn't send", friendlyError(e));
      } finally {
        setBusy(false);
      }
    })(),
  );

  return (
    <GlassPanel radius={20} style={{ gap: 12, padding: 16 }}>
      <Text variant="h3">Send {U.spend}</Text>
      <Input label="Buyer's Zynalive ID" value={id} onChangeText={(t) => setId(t.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" placeholder="8-digit ID" />
      <Input label={U.Spend} value={amount} onChangeText={(t) => setAmount(t.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" placeholder="e.g. 100000"
        error={tooMuch ? `Only ${available.toLocaleString()} available` : undefined} />
      <Button title={`Send ${n > 0 ? units(n) : U.spend}`} onPress={go} loading={busy} disabled={!valid || offline || disabled} />
      <Text variant="caption" muted>Check the buyer&apos;s ID with them and send only after their JazzCash or Easypaisa payment arrives.</Text>
    </GlassPanel>
  );
}

const KIND: Record<string, string> = { stock_added: 'Stock bought', stock_removed: 'Stock taken back', topup: 'Balance topped up', taken_back: 'Balance taken back' };

/** Movements: top-ups and sends, newest first. */
/** `onSlip`: show a Slip button on each "Sent" row (reseller confirmation slip). */
export function TransferHistory({ entries, empty = 'No movements yet.', onSlip }: { entries: TransferEntry[]; empty?: string; onSlip?: (e: TransferEntry) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 0 }}>
      <Text variant="h3" style={{ marginBottom: 6 }}>History</Text>
      {entries.length === 0 && <Text muted>{empty}</Text>}
      {entries.map((e) => (
        <Row key={e.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.divider }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontWeight: '500' }}>
              {e.kind === 'sent' ? `Sent to ${e.recipient_name ?? 'a user'}${e.recipient_number ? ` · ${e.recipient_number}` : ''}` : KIND[e.kind] ?? e.kind}
            </Text>
            <Text variant="caption" faint>{new Date(e.created_at).toLocaleString()} · left {e.after.toLocaleString()}</Text>
          </View>
          <Text variant="label" color={e.delta > 0 ? c.success : c.text}>{e.delta > 0 ? '+' : ''}{e.delta.toLocaleString()}</Text>
          {onSlip && e.kind === 'sent' && (
            <Pressable onPress={() => onSlip(e)} accessibilityRole="button" accessibilityLabel="Confirmation slip" hitSlop={6}
              style={{ marginLeft: 10, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: c.primary }}>
              <Text variant="caption" color={c.primary} style={{ fontWeight: '700' }}>Slip</Text>
            </Pressable>
          )}
        </Row>
      ))}
    </View>
  );
}

function newKey() {
  return `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
