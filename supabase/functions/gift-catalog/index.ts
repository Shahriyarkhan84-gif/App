// The active gift catalog (icon, image, coin_price, category, section, sort) -- the same
// public, read-only rows `GiftSheet.tsx` used to read straight off the table on every open of the
// gift drawer, one of the most frequent reads in the whole app while a stream is live. Cached for
// 60s per cachedRead's "sensible expiry" rule; the actual coin charge for a gift always re-reads
// gift_catalog live inside the send_gift RPC, never from here. The cache holds the full list; region
// limits are applied per viewer on the way out.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { corsHeaders, json, requireEnv } from '../_shared/cors.ts';
import { giftsForViewer } from '../_shared/gift_regions.ts';
import { cachedRead } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const gifts = await cachedRead('cache:gift_catalog:v1', 60, async () => {
    const { data, error } = await adminClient()
      .from('gift_catalog')
      .select('id,name,icon,image,coin_price,category,section,sort,regions')
      .eq('active', true)
      .order('sort');
    if (error) throw error;
    return data;
  });
  const visible = await giftsForViewer(gifts ?? [], async () => {
    // my_region() reads the caller's own token, so the region can't be chosen by the client.
    const authorization = req.headers.get('Authorization');
    const caller = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), {
      auth: { persistSession: false },
      global: authorization ? { headers: { Authorization: authorization } } : {},
    });
    const { data, error } = await caller.rpc('my_region').single<{ code: string }>();
    if (error) console.error('my_region failed', error.message);
    return data?.code ?? 'GLOBAL'; // unknown region: show only worldwide gifts
  });
  return json({ gifts: visible }, 200);
});
