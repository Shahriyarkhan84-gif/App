import { useFocusedAsync } from './hooks';
import { useProfile } from './profile';
import { useSupabase } from './supabase';

/**
 * True when the signed-in person belongs to an agency (owner, admin, manager or agent), whatever
 * their account role — e.g. the platform owner who also runs an agency (owner, 13 Nov).
 */
export function useAgencyMember(): boolean {
  const supabase = useSupabase();
  const { profile } = useProfile();
  const { data } = useFocusedAsync(async () => {
    if (!profile) return false;
    const r = await supabase.from('agency_members').select('agency_id').eq('user_id', profile.id).limit(1);
    return !r.error && (r.data?.length ?? 0) > 0;
  }, [profile?.id], profile ? `agency-member:${profile.id}` : undefined);
  return data === true;
}
