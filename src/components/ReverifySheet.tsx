import { useSession } from '@clerk/clerk-expo';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { Button, Sheet, Text } from '@/components/ui';

/** What Clerk's useReverification hands us when an action (set password, add phone…) needs a fresh check. */
export type ReverifyRequest = { complete: () => void; cancel: () => void; level: 'first_factor' | 'second_factor' | 'multi_factor' | undefined };

type Factor = { strategy: 'email_code'; emailAddressId: string; safeIdentifier?: string } | { strategy: 'phone_code'; phoneNumberId: string; safeIdentifier?: string };

/**
 * "Confirm it's you": Clerk asks for this before sensitive account changes when the sign-in is not
 * recent ("You need to provide additional verification"). We send a one-time code to the account's
 * email (or phone), check it, then Clerk retries the original change. Cancelling cancels the change.
 */
export function ReverifySheet({ request, onDone }: { request: ReverifyRequest | null; onDone: () => void }) {
  const { session } = useSession();
  const [factor, setFactor] = useState<Factor | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef<ReverifyRequest | null>(null);

  useEffect(() => {
    if (!request || !session || started.current === request) return;
    started.current = request;
    let live = true;
    void (async () => {
      setBusy(true);
      setError(null);
      setCode('');
      try {
        const v = await session.startVerification({ level: request.level === 'second_factor' ? 'second_factor' : 'first_factor' });
        const factors = (v.supportedFirstFactors ?? []) as unknown as Factor[];
        const pick = factors.find((f) => f.strategy === 'email_code') ?? factors.find((f) => f.strategy === 'phone_code');
        if (!pick) throw new Error('This account has no email or phone to send a code to. Add one first, or sign out and sign in again.');
        await session.prepareFirstFactorVerification(pick as never);
        if (live) setFactor(pick);
      } catch (e) {
        if (live) setError(e instanceof Error && !('errors' in e) ? e.message : clerkErrorMessage(e));
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => { live = false; };
  }, [request, session]);

  const close = (ok: boolean) => {
    if (request) (ok ? request.complete : request.cancel)();
    started.current = null;
    setFactor(null);
    setCode('');
    setError(null);
    onDone();
  };

  const confirm = async () => {
    if (!session || !factor) return;
    setBusy(true);
    setError(null);
    try {
      const res = await session.attemptFirstFactorVerification({ strategy: factor.strategy, code: code.trim() } as never);
      if (res.status === 'complete') close(true);
      else setError('One more step is needed for this account. Sign out, sign in again, then retry.');
    } catch (e) {
      setError(clerkErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!request} onClose={() => close(false)} title="Confirm it's you">
      <View style={{ gap: 12 }}>
        <Text muted>
          {factor
            ? `For your safety, enter the code we sent to ${factor.safeIdentifier ?? (factor.strategy === 'email_code' ? 'your email' : 'your phone')}.`
            : busy ? 'Sending you a code…' : 'For your safety, we need to check it’s you.'}
        </Text>
        {factor && <OtpInput value={code} onChange={setCode} onComplete={() => void confirm()} />}
        {error && <Text color="#F87171">{error}</Text>}
        {factor && <Button title="Confirm" loading={busy} disabled={code.trim().length < 6} onPress={() => void confirm()} />}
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
