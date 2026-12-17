import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { env } from './env';

/**
 * Supabase Auth client for staff accounts moving off Clerk (owner, 17 Dec 2026;
 * docs/SUPABASE_AUTH_MIGRATION.md, Phase 0). Separate from the app's main `useSupabase()` client,
 * which authenticates every query with Clerk's token — that client can't also run its own
 * `supabase.auth` session, so sign-in/sign-out for a Supabase-Auth staff account happens here, and
 * `SupabaseProvider` reads this client's session to decide which token to send with data requests.
 *
 * Created lazily (like the main client inside `SupabaseProvider`'s `useMemo`), not at module load —
 * `env.supabaseUrl` is empty in the Jest environment, which `createClient` rejects immediately.
 */
let client: SupabaseClient | null = null;
export const staffAuthClient = {
  get auth() {
    if (!client) {
      client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
        auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
      });
    }
    return client.auth;
  },
};
