import * as SecureStore from 'expo-secure-store';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { env } from './env';

/**
 * Staff accounts include OWNER_ADMIN/SUPER_ADMIN, so this session must not sit in AsyncStorage
 * (plaintext, readable by anything with filesystem access to the app's sandbox) the way a regular
 * user's would be an acceptable risk for -- Keychain/Keystore via SecureStore, like the main app's
 * Clerk tokens in api-client.ts (29 Dec 2026 weekly security test, WS-082).
 */
const secureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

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
        auth: { storage: secureStoreAdapter, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
      });
    }
    return client.auth;
  },
};

/**
 * This sign-in's Supabase Auth session, if any (28 Dec 2026). `StaffTwoStepGate`/`StaffSecurityCard`
 * used to check only Clerk's `useUser()` for whether a staff portal account is signed in, so a
 * Supabase-Auth staff account (e.g. "Create staff ID") never saw the two-step screen at all — the
 * gate rendered the portal straight through, with no way to ever call `staff_totp_verify()`.
 */
export function useStaffAuthSession() {
  const [state, setState] = useState<{ session: Session | null; isLoaded: boolean }>({ session: null, isLoaded: false });
  useEffect(() => {
    let active = true;
    void staffAuthClient.auth.getSession().then(({ data }) => {
      if (active) setState({ session: data.session, isLoaded: true });
    });
    const { data: sub } = staffAuthClient.auth.onAuthStateChange((_event, session) => {
      if (active) setState({ session, isLoaded: true });
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  return state;
}
