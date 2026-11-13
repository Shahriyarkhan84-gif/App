import { useFocusedAsync } from '@/lib/hooks';
import type { MyLevels } from '@/lib/levels';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';

/** Your Wealth and Host levels (shared cache with the Me cards). */
export function useMyLevels() {
  const supabase = useSupabase();
  const { profile } = useProfile();
  return useFocusedAsync(async () => {
    if (!profile) return null;
    const r = await supabase.rpc('my_levels');
    if (r.error) throw r.error;
    return r.data as MyLevels;
  }, [profile?.id], profile ? `me-levels:${profile.id}` : undefined);
}
