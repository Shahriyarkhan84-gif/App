import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useSupabase } from '@/lib/supabase';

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
