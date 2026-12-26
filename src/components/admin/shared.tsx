import { useState, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { GlassPanel } from '@/components/ui';

/** Runs an admin RPC, then `after()`; failures show a plain-English alert. */
export function useAct() {
  const supabase = useSupabase();
  return async (fn: string, args: Record<string, unknown>, after: () => void) => {
    try {
      await rpc(supabase, fn, args);
      after();
    } catch (e) {
      Alert.alert('Action failed', friendlyError(e));
    }
  };
}

/**
 * A "Load more"-paginated admin list RPC (admin_users, admin_hosts, admin_payments — each takes
 * p_q/p_status-style filter args plus p_limit/p_offset). Resets to page 0 whenever the filter args
 * change; each `loadMore()` appends the next page onto what's already loaded.
 */
export function usePaginatedRpc<Row>(supabase: SupabaseClient, fn: string, filterArgs: Record<string, unknown>, pageSize = 100) {
  const filterKey = JSON.stringify(filterArgs);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  // Reset to page 0 the moment the filters change, during render rather than a post-render effect
  // (https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes).
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(0);
    setRows([]);
  }
  const { data, error, loading, reload } = useFocusedAsync(
    () => rpc<Row[]>(supabase, fn, { ...filterArgs, p_limit: pageSize, p_offset: page * pageSize }),
    [filterKey, page],
  );
  const [prevData, setPrevData] = useState<Row[] | undefined>(undefined);
  if (data && data !== prevData) {
    setPrevData(data);
    setRows((prev) => (page === 0 ? data : [...prev, ...data]));
  }
  return {
    rows, error, reload,
    loading: loading && page === 0,
    loadingMore: loading && page > 0,
    hasMore: (data?.length ?? 0) === pageSize,
    loadMore: () => setPage((p) => p + 1),
  };
}

/** Content column of every admin section. */
export const listStyle = { paddingHorizontal: 16, paddingBottom: 32, gap: 12, maxWidth: 1100, width: '100%', alignSelf: 'center' } as const;

/** Drop-in replacement for the app's `Card`, but frosted glass over the admin console's coral backdrop (owner, 17 Dec 2026). */
export function AdminCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const flat = StyleSheet.flatten(style);
  const r = (flat?.borderRadius as number | undefined) ?? 24;
  return (
    <GlassPanel radius={r} style={[{ padding: 16, gap: 8 }, style]}>
      {children}
    </GlassPanel>
  );
}
