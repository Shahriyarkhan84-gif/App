import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { Profile } from './types';

export type Person = Pick<Profile, 'id' | 'user_number' | 'display_name' | 'username' | 'avatar_url' | 'country'>;

/** People search by name, @username, or 8-digit ID (the same number is their Host ID).
 * Shared by Party's search (rooms + people) and Home's inline search, so both look someone
 * up the same way (owner, 18 Dec 2026: "party page search and home page search are different but linked"). */
export function usePeopleSearch(supabase: SupabaseClient, query: string) {
  const q = query.trim();
  const [people, setPeople] = useState<{ q: string; rows: Person[]; failed?: boolean } | null>(null);

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      let rows: Person[] = [];
      let failed = false;
      if (/^\d{8}$/.test(q)) {
        const { data, error } = await supabase.from('profiles').select('id,user_number,display_name,username,avatar_url,country')
          .eq('user_number', Number(q)).is('deleted_at', null).limit(1);
        if (error) failed = true;
        rows = (data ?? []) as Person[];
      } else {
        // Characters that would break the filter syntax are dropped; too short a term searches nothing.
        const term = q.replace(/[%_,()@*.:"\\]/g, ' ').trim();
        if (term.length >= 2) {
          const { data, error } = await supabase.from('profiles').select('id,user_number,display_name,username,avatar_url,country')
            .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`).is('deleted_at', null).limit(10);
          if (error) failed = true;
          rows = (data ?? []) as Person[];
        }
      }
      if (!cancelled) setPeople({ q, rows, failed });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, supabase]);

  const searching = q.length >= 2;
  const ready = searching && people?.q === q;
  return { rows: ready ? people.rows : [], failed: !!(ready && people.failed), searching, pending: searching && !ready };
}
