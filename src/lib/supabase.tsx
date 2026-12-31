import 'react-native-url-polyfill/auto';

import { useAuth } from '@clerk/clerk-expo';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { env } from './env';
import { staffAuthClient } from './staffAuth';

const SupabaseContext = createContext<SupabaseClient | null>(null);

/**
 * Supabase client authenticated with the Clerk session token (Supabase
 * "third-party auth" integration). Row Level Security policies read the Clerk
 * user id from `auth.jwt() ->> 'sub'`.
 *
 * Staff accounts moving off Clerk (owner, 17 Dec 2026; docs/SUPABASE_AUTH_MIGRATION.md, Phase 0)
 * sign in through `staffAuthClient` instead; if that client holds a session, its token is used here
 * so every query is authenticated the same way regardless of which system the signed-in account used.
 * Nothing changes for the Clerk path when no such session exists.
 */
export function SupabaseProvider({ children }: { children: ReactNode }) {
  // Clerk's getToken is stable and returns a fresh (cached) session JWT.
  const { getToken } = useAuth();

  const client = useMemo(
    () =>
      createClient(env.supabaseUrl, env.supabaseAnonKey, {
        // Third-party auth via `accessToken` (Clerk, or the staff Supabase-Auth session below) means
        // this client must not also run its own GoTrueClient session: left at the library defaults,
        // it would persist to the SAME storage key `staffAuthClient` uses (same project, no custom
        // storageKey on either client) and run its own independent auto-refresh/session-ensure calls
        // alongside it, for no purpose this client has any use for.
        // (Not the cause of the "Secure your account first" bounce-back the owner reported 31 Dec
        // 2026 -- that was StaffSignIn.tsx's portal-role check reading `profiles` directly, which
        // 403'd with no table grant and, its error unchecked, looked exactly like "no access";
        // see my_staff_role() and StaffSignIn.tsx for the real fix.)
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        accessToken: async () => {
          const {
            data: { session },
          } = await staffAuthClient.auth.getSession();
          if (session?.access_token) return session.access_token;
          return (await getToken()) ?? null;
        },
      }),
    [getToken],
  );

  return <SupabaseContext.Provider value={client}>{children}</SupabaseContext.Provider>;
}

export function useSupabase() {
  const client = useContext(SupabaseContext);
  if (!client) throw new Error('useSupabase must be used inside <SupabaseProvider>');
  return client;
}
