// GET the active gift catalog (icon, image, coin_price, category, section, sort) -- the same
// public, read-only rows `GiftSheet.tsx` used to read straight off the table on every open of the
// gift drawer, one of the most frequent reads in the whole app while a stream is live. Cached for
// 60s per cachedRead's "sensible expiry" rule; the actual coin charge for a gift always re-reads
// gift_catalog live inside the send_gift RPC, never from here.
import { corsHeaders, json } from '../_shared/cors.ts';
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
  return json({ gifts }, 200);
});
