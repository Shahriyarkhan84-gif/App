import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useSupabase } from '@/lib/supabase';
import { GlassPanel } from '@/components/admin/Dashboard';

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
