import { useAuth, useUser } from '@clerk/clerk-expo';
import { clearAsyncCache } from './hooks';
import { getLocales } from 'expo-localization';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { rpc } from './api';
import { Sentry } from './sentry';
import { useStaffAuthSession } from './staffAuth';
import { useSupabase } from './supabase';
import type { Profile } from './types';

export type VerificationStatus = 'unverified' | 'pending' | 'in_review' | 'approved' | 'declined';
export type HostInfo = {
  host_code: string;
  agency_id: string | null;
  status: string;
  verification_status: VerificationStatus;
  /** Had a hosts row before the 17 Dec 2026 verification gate; exempt from it (go_live, become_host). */
  grandfathered: boolean;
};

type ProfileState = {
  profile: Profile | null;
  host: HostInfo | null;
  loading: boolean;
  error: Error | null;
  reload: () => Promise<void>;
  isHost: boolean;
  isPlatformAdmin: boolean;
  /** Only the owner (h1.zynalive.com); SUPER_ADMIN is senior staff, not the owner. */
  isOwner: boolean;
};

const ProfileContext = createContext<ProfileState | null>(null);

/** Ensures the signed-in user has a profile + wallet and exposes it (role is read-only). */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const supabase = useSupabase();
  const { isSignedIn: clerkSignedIn } = useAuth();
  const { user } = useUser();
  // A staff account signed in through Supabase Auth instead of Clerk (31 Dec 2026) never reached
  // this far: `isSignedIn`/`userId` below were Clerk-only, so `reload()` never fired and `profile`
  // stayed null forever -- every `isPlatformAdmin`/`isOwner` check in the consoles (AdminConsole.tsx)
  // silently read false for a real SUPER_ADMIN/OWNER_ADMIN staff session.
  const { session: staffSession } = useStaffAuthSession();
  const isSignedIn = !!clerkSignedIn || !!staffSession;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [host, setHost] = useState<HostInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Email sign-ups have no full name: fall back to the username they chose, so they aren't "Zynalive user".
  const fullName = user?.fullName || user?.username || null;
  // Which session is this -- Clerk's user id, or the staff Supabase Auth session's own id. Only
  // used to notice an account switch and to drop a stale reply; it is not `profile.id` (a staff
  // profile's id is a separate, server-assigned value, never equal to its auth_user_id).
  const identityKey = user?.id ?? staffSession?.user.id ?? null;

  // Switching accounts on one device must never show the previous user's profile, role or menus.
  const [seenUser, setSeenUser] = useState(identityKey);
  if (seenUser !== identityKey) {
    setSeenUser(identityKey);
    // Another account (or signed out): forget every cached screen so nothing from the old one shows.
    clearAsyncCache();
    setProfile(null);
    setHost(null);
    setError(null);
  }

  // The session signed in right now (not the one a request started for), so a slow reply for a
  // previous account can't overwrite the current one.
  const currentIdentity = useRef(identityKey);
  useEffect(() => {
    currentIdentity.current = identityKey;
  }, [identityKey]);

  const reload = useCallback(async () => {
    const requestIdentity = identityKey;
    setLoading(true);
    try {
      // Both at once (one round trip to the far-away server instead of two). A consumer profile's
      // id is the Clerk user id, so the host row can be read before ensure_profile returns; a staff
      // profile's id isn't, so this just finds no row for them, which is correct (staff aren't hosts).
      const [p, { data: h }] = await Promise.all([
        rpc<Profile>(supabase, 'ensure_profile', { p_display_name: fullName, p_region: getLocales()[0]?.regionCode ?? null }),
        supabase.from('hosts').select('host_code,agency_id,status,verification_status,grandfathered').eq('user_id', requestIdentity!).maybeSingle(),
      ]);
      if (currentIdentity.current !== requestIdentity) return;
      setProfile(p);
      setHost(h ?? null);
      setError(null);
    } catch (e) {
      if (currentIdentity.current !== requestIdentity) return;
      setError(e as Error);
      Sentry.captureException(e);
    } finally {
      setLoading(false);
    }
  }, [supabase, fullName, identityKey]);

  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    // Deferred so the state updates happen outside the effect body.
    const t = setTimeout(() => {
      if (!cancelled) void reload();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [isSignedIn, reload]);

  const mine = isSignedIn ? profile : null;
  const myHost = mine ? host : null;
  const value: ProfileState = {
    profile: mine,
    host: myHost,
    loading,
    error,
    reload,
    isHost: !!myHost && myHost.status === 'active',
    isPlatformAdmin: mine?.role === 'OWNER_ADMIN' || mine?.role === 'SUPER_ADMIN',
    isOwner: mine?.role === 'OWNER_ADMIN',
  };
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside <ProfileProvider>');
  return ctx;
}
