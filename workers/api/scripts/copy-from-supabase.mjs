// One-time (and repeatable) copy of phase-1 data from Supabase into D1 (zynalive-db).
// Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/copy-from-supabase.mjs > /tmp/copy.sql
//        npx wrangler d1 execute zynalive-db --remote --file /tmp/copy.sql
// Server-side only: the service key never goes into the app or the repo. Uses INSERT OR REPLACE, so
// running it again updates rows instead of duplicating them. Money tables are not copied (later phase).
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }

const lit = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'boolean' ? (v ? '1' : '0')
  : typeof v === 'number' ? String(v) : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'` : `'${String(v).replace(/'/g, "''")}'`;

async function rows(table, select) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${url}/rest/v1/${table}?select=${select}`, { headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
    const page = await r.json(); out.push(...page); if (page.length < 1000) return out;
  }
}

const tables = [
  ['profiles', 'id,user_number,username,display_name,avatar_url,bio,country,language,email,role,status,status_until,verified_at,deleted_at,signup_country,active_frame_id,who_can_message,hide_from_nearby,hide_location,message_requests,pk_invites_followers_only,interests,is_official,is_test,created_at'],
  ['follows', 'follower_id,followee_id,created_at'],
  ['user_blocks', 'blocker_id,blocked_id,created_at'],
  ['notification_settings', 'user_id,muted,updated_at'],
  ['notifications', 'id,user_id,type,title,body,data,read_at,created_at'],
  ['gift_catalog', 'id,name,icon,image,coin_price,active,sort,regions,category,section'],
  ['events', 'id,title,description,kind,region,starts_at,ends_at,status,created_at'],
  ['rooms', 'id,host_id,title,category,cover_url,status,viewer_count,mode,updated_at'],
];
const lines = ['PRAGMA defer_foreign_keys = true;'];
for (const [t, cols] of tables) {
  const list = cols.split(',');
  for (const r of await rows(t, cols)) lines.push(`INSERT OR REPLACE INTO ${t} (${cols}) VALUES (${list.map((c) => lit(r[c])).join(',')});`);
  console.error(`${t}: done`);
}
process.stdout.write(lines.join('\n') + '\n');
