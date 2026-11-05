import { useSession, useUser } from '@clerk/clerk-expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { Button, Sheet, Text } from '@/components/ui';
import { maskEmail } from '@/lib/mask';
import { useTheme } from '@/lib/theme';

/** What Clerk's useReverification hands us when an action (set password, add phone…) needs a fresh check. */
export type ReverifyRequest = { complete: () => void; cancel: () => void; level: 'first_factor' | 'second_factor' | 'multi_factor' | undefined };

type Factor = { strategy: 'email_code'; emailAddressId: string; safeIdentifier?: string } | { strategy: 'phone_code'; phoneNumberId: string; safeIdentifier?: string };

/**
 * "Confirm it's you": Clerk asks for this before sensitive account changes when the sign-in is not
 * recent. The 6 code boxes show at once; we send a one-time code to the account's email (or phone),
 * check it, then Clerk retries the original change. Cancelling cancels the change.
 *
 * Asking Clerk for a code changes the session object, so the send must not be tied to it: the result
 * is kept only if the sheet is still on the same request (5 Nov 2026: it stuck on "Sending you a code…").
 */
export function ReverifySheet({ request, onDone }: { request: ReverifyRequest | null; onDone: () => void }) {
  const { session } = useSession();
  const { user } = useUser();
  const { c } = useTheme();
  const [factor, setFactor] = useState<Factor | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const current = useRef<ReverifyRequest | null>(null);
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);

  const send = useCallback(async (req: ReverifyRequest) => {
    const s = sessionRef.current;
    if (!s) return;
    setSending(true);
    setError(null);
    try {
      const v = await s.startVerification({ level: req.level === 'second_factor' ? 'second_factor' : 'first_factor' });
      const factors = (v.supportedFirstFactors ?? []) as unknown as Factor[];
      const pick = factors.find((f) => f.strategy === 'email_code') ?? factors.find((f) => f.strategy === 'phone_code');
      if (!pick) throw new Error('This account has no email or phone to send a code to. Add one first, or sign out and sign in again.');
      await (sessionRef.current ?? s).prepareFirstFactorVerification(pick as never);
      if (current.current === req) setFactor(pick);
    } catch (e) {
      if (current.current === req) setError(e instanceof Error && !('errors' in e) ? e.message : clerkErrorMessage(e));
    } finally {
      if (current.current === req) setSending(false);
    }
  }, []);

  useEffect(() => {
    if (!request || current.current === request) return;
    current.current = request;
    const t = setTimeout(() => {
      setFactor(null);
      setCode('');
      void send(request);
    }, 0);
    return () => clearTimeout(t);
  }, [request, send]);

  const close = (ok: boolean) => {
    if (request) (ok ? request.complete : request.cancel)();
    current.current = null;
    setFactor(null);
    setCode('');
    setError(null);
    setSending(false);
    onDone();
  };

  const confirm = async (value = code) => {
    const s = sessionRef.current;
    if (!s || !factor || value.trim().length < 6) return;
    setChecking(true);
    setError(null);
    try {
      const res = await s.attemptFirstFactorVerification({ strategy: factor.strategy, code: value.trim() } as never);
      if (res.status === 'complete') close(true);
      else setError('One more step is needed for this account. Sign out, sign in again, then retry.');
    } catch (e) {
      setError(clerkErrorMessage(e));
      setCode('');
    } finally {
      setChecking(false);
    }
  };

  const fallbackEmail = user?.primaryEmailAddress?.emailAddress;
  const where = factor?.safeIdentifier ?? (fallbackEmail ? maskEmail(fallbackEmail) : factor?.strategy === 'phone_code' ? 'your phone' : 'your email');

  return (
    <Sheet visible={!!request} onClose={() => close(false)} title="Confirm it's you">
      <View style={{ gap: 14 }}>
        <Text muted>{`For your safety, enter the 6-digit code we ${factor ? 'sent' : 'are sending'} to ${where}.`}</Text>
        <OtpInput value={code} onChange={setCode} onComplete={(v) => void confirm(v)} error={!!error} disabled={checking} />
        {sending && <Text variant="caption" muted>Sending the code…</Text>}
        {error && <Text color={c.danger} accessibilityRole="alert">{error}</Text>}
        <Button title="Confirm" loading={checking} disabled={!factor || code.trim().length < 6} onPress={() => void confirm()} />
        <Pressable onPress={() => request && void send(request)} disabled={sending || !request} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6, opacity: sending ? 0.5 : 1 }}>
          <Text color={c.primary} style={{ fontWeight: '700' }}>{factor ? 'Send a new code' : 'Try sending again'}</Text>
        </Pressable>
        <Button title="Cancel" variant="ghost" onPress={() => close(false)} />
      </View>
    </Sheet>
  );
}

/** The reverification sheet state for one screen: pass `onNeedsReverification` to Clerk's useReverification and render `sheet`. */
export function useReverifySheet() {
  const [request, setRequest] = useState<ReverifyRequest | null>(null);
  return {
    onNeedsReverification: (r: ReverifyRequest) => setRequest(r),
    sheet: <ReverifySheet request={request} onDone={() => setRequest(null)} />,
  };
}
