import type { SupabaseClient } from '@supabase/supabase-js';

import { rpc } from './api';
import { useAsync } from './hooks';
import { useSupabase } from './supabase';

/**
 * Staff two-step verification on our own server (owner, 10 Dec 2026): a 6-digit code from an
 * authenticator app, checked by the database (migration 20261210010000). A correct code verifies
 * this sign-in for 12 hours.
 */
export type TwoStepStatus = { enabled: boolean; verified: boolean };
type CodeResult = { ok: boolean; error?: string; codes?: string[] };

const call = async (supabase: SupabaseClient, fn: string, code: string) => {
  const r = await rpc<CodeResult>(supabase, fn, { p_code: code });
  if (!r.ok) throw new Error(r.error ?? 'wrong_authenticator_code');
  return r;
};

export const twoStep = {
  status: (s: SupabaseClient) => rpc<TwoStepStatus>(s, 'staff_totp_status'),
  begin: (s: SupabaseClient) => rpc<{ secret: string; uri: string }>(s, 'staff_totp_begin'),
  confirm: async (s: SupabaseClient, code: string) => (await call(s, 'staff_totp_confirm', code)).codes ?? [],
  verify: async (s: SupabaseClient, code: string) => { await call(s, 'staff_totp_verify', code); },
  newBackupCodes: async (s: SupabaseClient, code: string) => (await call(s, 'staff_totp_new_backup_codes', code)).codes ?? [],
  disable: async (s: SupabaseClient, code: string) => { await call(s, 'staff_totp_disable', code); },
};

/** Whether two-step is on for this account and whether this sign-in has passed it. */
export function useTwoStepStatus(enabled = true) {
  const supabase = useSupabase();
  return useAsync(() => (enabled ? twoStep.status(supabase) : Promise.resolve(null)), [supabase, enabled]);
}
