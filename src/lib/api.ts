import type { SupabaseClient } from '@supabase/supabase-js';
import { FunctionRegion, FunctionsHttpError } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';

type ErrorBody = { error?: { code?: string; message?: string } };

/** Calls a Supabase Edge Function and surfaces its `{ error: { code } }` shape as Error(code). */
export async function invokeFn<T>(supabase: SupabaseClient, name: string, body: Record<string, unknown> | FormData): Promise<T> {
  // Run the function next to the database (us-east-1): otherwise it runs near the caller and each of
  // its database reads crosses the ocean again.
  const { data, error } = await supabase.functions.invoke<T>(name, { body, region: FunctionRegion.UsEast1 });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = (await error.context.json().catch(() => ({}))) as ErrorBody;
      // A function that isn't deployed answers 404 with no error code: say so instead of "try again".
      const status = (error.context as Response | undefined)?.status;
      // Keep the HTTP status so error screens can show it (errorDetail) when the code is unknown.
      throw Object.assign(new Error(payload.error?.code ?? (status === 404 ? 'not_configured' : 'unknown')), { status });
    }
    throw error;
  }
  return data as T;
}

/** Calls a Postgres RPC; throws Error(<exception code>) on failure. */
export async function rpc<T = unknown>(supabase: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/**
 * Calls an endpoint on the Cloudflare Worker (`workers/api`, `env.cfApiUrl` —
 * docs/CLOUDFLARE_MIGRATION.md), surfacing its `{ error: { code } }` shape as `Error(code)`, same as
 * `invokeFn` for Edge Functions, so `errorCode`/`friendlyError` work unchanged on either. Throws
 * Error('not_configured') when `cfApiUrl` is blank.
 */
export async function callWorker<T>(cfApiUrl: string, path: string, body: Record<string, unknown>): Promise<T> {
  if (!cfApiUrl) throw new Error('not_configured');
  const res = await fetch(`${cfApiUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => { throw Object.assign(new Error('unknown'), { status: undefined }); });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as ErrorBody;
    throw Object.assign(new Error(payload.error?.code ?? 'unknown'), { status: res.status });
  }
  return (await res.json()) as T;
}

/**
 * Smart search (Pinecone, by meaning, any of en/ur/hi): ranked ids of live rooms. `similarTo` finds
 * lives like a live room. Throws Error('not_configured') until the Pinecone key is set.
 */
export function smartSearch(supabase: SupabaseClient, args: { q?: string; similarTo?: string; limit?: number }) {
  return invokeFn<{ results: { id: string; score: number }[] }>(supabase, 'smart-search', args);
}

export function getLiveKitToken(supabase: SupabaseClient, roomId: string, as: 'viewer' | 'host' | 'guest') {
  return invokeFn<{ token: string; url: string }>(supabase, 'livekit-token', { roomId, as });
}

export function startCoinCheckout(supabase: SupabaseClient, packageId: number, returnTo: string) {
  return invokeFn<{ url: string }>(supabase, 'coins-checkout', { packageId, returnTo });
}

/**
 * Applies a kick, block, mute or seat removal to the live video at once (otherwise it waits for the
 * person to reconnect). Best effort: the database decision already stands if this fails.
 */
export function enforceInRoom(supabase: SupabaseClient, roomId: string, userId: string) {
  return invokeFn<{ applied: string }>(supabase, 'livekit-enforce', { roomId, userId }).catch(() => null);
}

/** Asks the server to check the buyer's open payments with Stripe and credit or close them. */
export function reconcilePayments(supabase: SupabaseClient) {
  return invokeFn<{ credited: number; failed: number; pending: number }>(supabase, 'payments-reconcile', {});
}

/** Wakes the host's own automatic payouts (safety net if the database's wake-up was missed). Best effort. */
export function sendMyPayouts(supabase: SupabaseClient) {
  return invokeFn<{ sent: number; failed: number }>(supabase, 'payouts-send', {}).catch(() => null);
}

/** Starts Didit identity verification for the signed-in host; returns the hosted URL. */
export function startHostVerification(supabase: SupabaseClient, returnTo: string, language?: string) {
  return invokeFn<{ url: string }>(supabase, 'didit-session', { returnTo, language });
}

/** Permanently deletes the signed-in account (personal data removed; money records kept). */
export function deleteAccount(supabase: SupabaseClient) {
  return invokeFn<{ deleted: boolean }>(supabase, 'delete-account', {});
}

export type HostApplicationResult = { id: string; status: 'approved' | 'in_review' | 'declined'; reasons: string[] };

/** Sends the in-app host application (details + CNIC/face photos) to the host-application function. */
export function submitHostApplication(supabase: SupabaseClient, form: FormData) {
  return invokeFn<HostApplicationResult>(supabase, 'host-application', form);
}

/** Random idempotency key for money-moving requests (gifts). */
export function idempotencyKey() {
  return randomUUID();
}
