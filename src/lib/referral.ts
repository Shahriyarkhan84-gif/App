import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef } from 'react';

import { env } from './env';
import { useProfile } from './profile';
import { useSupabase } from './supabase';

const KEY = 'zl.referral-code';

/** The invite link for a user's ID (zynalive.com/i/<ID>). */
export function inviteLink(userNumber: number | string) {
  const base = (env.siteUrl || 'https://zynalive.com').replace(/\/$/, '');
  return `${base}/i/${userNumber}`;
}

/** An ID from an invite link: 8 digits, else null. */
export function parseInviteCode(raw: string | null | undefined): number | null {
  const m = String(raw ?? '').trim().match(/^\d{6,10}$/);
  return m ? Number(m[0]) : null;
}

/** Remember the code from an invite link until the person is signed in. */
export async function saveInviteCode(code: number) {
  try { await AsyncStorage.setItem(KEY, String(code)); } catch { /* storage blocked: the code can still be typed on the Referral page */ }
}

/**
 * After sign-in, credit a remembered invite code to its inviter once (the server only accepts it
 * for accounts under 7 days old, never your own code, and only once). The code is cleared either way.
 */
export function useClaimInviteCode() {
  const supabase = useSupabase();
  const { profile } = useProfile();
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!profile || done.current === profile.id) return;
    done.current = profile.id;
    void (async () => {
      let code: number | null = null;
      try { code = parseInviteCode(await AsyncStorage.getItem(KEY)); } catch { return; }
      if (code == null) return;
      await supabase.rpc('claim_referral', { p_code: code });
      try { await AsyncStorage.removeItem(KEY); } catch { /* nothing to do */ }
    })();
  }, [profile, supabase]);
}
