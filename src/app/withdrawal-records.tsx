import { useAuth } from '@clerk/clerk-expo';
import { FlatList, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Row, Screen, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { formatMoney } from '@/lib/types';
import { statusLabel, type Withdrawal } from '@/lib/withdrawals';

/** Earnings → Record (top right): every withdrawal with its amount, beans, date and status. */
export default function WithdrawalRecordsScreen() {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const offline = useOffline();
  const { data, error, loading, reload, loadedAt } = useFocusedAsync(async () => {
    const r = await supabase.from('withdrawals').select('*').eq('host_id', userId!).order('created_at', { ascending: false }).limit(100);
    if (r.error) throw r.error;
    return (r.data ?? []) as Withdrawal[];
  }, [userId], 'withdrawal-records');

  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, loadedAt, isEmpty: (d) => d.length === 0,
        empty: { title: 'No withdrawals yet', body: `When you withdraw ${U.earn}, each one shows here with its status.` } })}>
        <FlatList
          data={data ?? []}
          keyExtractor={(w) => w.id}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          renderItem={({ item: w }) => (
            <Row style={{ justifyContent: 'space-between', padding: 14, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
              <View style={{ flexShrink: 1 }}>
                <Text style={{ fontWeight: '800' }}>{formatMoney(w.amount_minor, w.currency)}</Text>
                <Text variant="caption" muted>{w.coins.toLocaleString()} {U.earn} · {new Date(w.created_at).toLocaleDateString()}{w.review_note ? ` · ${w.review_note}` : ''}</Text>
              </View>
              <Text variant="label" color={w.status === 'rejected' ? c.danger : w.status === 'paid' ? c.success : c.warning}>{statusLabel(w)}</Text>
            </Row>
          )}
        />
      </StateView>
    </Screen>
  );
}
