import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui';
import { LEVEL_TIERS, tierOf } from '@/lib/levels';
import { useSupabase } from '@/lib/supabase';

/** Small level badge (Wealth: diamond, Host: mic), coloured by level group. */
export function LevelBadge({ kind, level, size = 'sm' }: { kind: 'wealth' | 'host'; level: number; size?: 'sm' | 'md' }) {
  const color = LEVEL_TIERS[tierOf(level)].color;
  const fs = size === 'md' ? 12 : 10;
  return (
    <View accessible accessibilityLabel={`${kind === 'host' ? 'Host' : 'Wealth'} level ${level}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: size === 'md' ? 6 : 4, paddingVertical: 1, borderRadius: 5, backgroundColor: color, alignSelf: 'flex-start' }}>
      <Ionicons name={kind === 'host' ? 'mic' : 'diamond'} size={fs} color="#fff" />
      <Text color="#fff" style={{ fontSize: fs, fontWeight: '800', lineHeight: fs + 3 }}>{level}</Text>
    </View>
  );
}

type Levels = { wealth: number; host: number };
const cache = new Map<string, { at: number; v: Levels }>();
const TTL = 5 * 60_000;

/** Wealth and host level of people in a room (for their badges), fetched in batches and cached. */
export function useLevelsOf(ids: string[]): Map<string, Levels> {
  const supabase = useSupabase();
  const [, bump] = useState(0);
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    const now = Date.now();
    const missing = key ? key.split(',').filter((id) => (cache.get(id)?.at ?? 0) < now - TTL).slice(0, 100) : [];
    if (missing.length === 0) return;
    let live = true;
    void supabase.rpc('levels_of', { p_users: missing }).then(({ data, error }) => {
      if (error || !data) return;
      const got = data as Record<string, Levels>;
      for (const id of missing) if (got[id]) cache.set(id, { at: Date.now(), v: got[id] });
      if (live) bump((n) => n + 1);
    });
    return () => { live = false; };
  }, [key, supabase]);
  const out = new Map<string, Levels>();
  for (const id of ids) { const e = cache.get(id); if (e) out.set(id, e.v); }
  return out;
}
