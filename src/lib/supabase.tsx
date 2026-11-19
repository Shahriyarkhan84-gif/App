import 'react-native-url-polyfill/auto';

import { useAuth } from '@clerk/clerk-expo';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { env } from './env';

const SupabaseContext = createContext<SupabaseClient | null>(null);
const ReadContext = createContext<SupabaseClient | null>(null);

/**
 * Supabase client authenticated with the Clerk session token (Supabase
 * "third-party auth" integration). Row Level Security policies read the Clerk
 * user id from `auth.jwt() ->> 'sub'`.
 */
export function SupabaseProvider({ children }: { children: ReactNode }) {
  // Clerk's getToken is stable and returns a fresh (cached) session JWT.
  const { getToken } = useAuth();

  const client = useMemo(
    () =>
      createClient(env.supabaseUrl, env.supabaseAnonKey, {
        accessToken: async () => (await getToken()) ?? null,
      }),
    [getToken],
  );
  // Read Replica / load balancer client (EXPO_PUBLIC_SUPABASE_READ_URL). Same keys and sign-in;
  // without the setting it is simply the main client.
  const reader = useMemo(
    () =>
      env.supabaseReadUrl && env.supabaseReadUrl !== env.supabaseUrl
        ? createClient(env.supabaseReadUrl, env.supabaseAnonKey, { accessToken: async () => (await getToken()) ?? null })
        : client,
    [client, getToken],
  );

  return (
    <SupabaseContext.Provider value={client}>
      <ReadContext.Provider value={reader}>{children}</ReadContext.Provider>
    </SupabaseContext.Provider>
  );
}

export function useSupabase() {
  const client = useContext(SupabaseContext);
  if (!client) throw new Error('useSupabase must be used inside <SupabaseProvider>');
  return client;
}

/**
 * Client for read-only screens that can show data a few seconds old (Home live list). Reads may be
 * served by a Read Replica. Never use it for wallets, balances, payments, roles, or a read right
 * after your own write: those use useSupabase(), which always talks to the primary database.
 */
export function useSupabaseRead() {
  const client = useContext(ReadContext);
  if (!client) throw new Error('useSupabaseRead must be used inside <SupabaseProvider>');
  return client;
}
