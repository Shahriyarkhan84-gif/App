import { useSession, useUser } from '@clerk/clerk-expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { OtpInput } from '@/components/OtpInput';
import { Button, Sheet, Text } from '@/components/ui';
import { maskPhone } from '@/lib/mask';
import { useTheme } from '@/lib/theme';

/**
 * Withdrawal phone check, design A (owner, 14 Nov): after Transfer, a sheet sends a 6-digit SMS code to
 * the host's verified number (a Clerk first-factor check of this session) and, once it's right, runs
 * the withdrawal. The server refuses withdrawals without a check in the last 10 minutes (`fva` claim).
 */
export function WithdrawPhoneSheet({ visible, amountLabel, onVerified, onClose }: {
  visible: boolean; amountLabel: string; onVerified: () => void; onClose: () => void;
}) {
  const { session } = useSession();
  const { user } = useUser();
  const { c } = useTheme();
  const phone = user?.phoneNumbers.find((p) => p.verification?.status === 'verified') ?? null;
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [checking, setChecking] = useState(false);
  const [wait, setWait] = useState(0);
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);

  const send = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || !phone) return;
    setSending(true);
    setError(null);
    try {
      const v = await s.startVerification({ level: 'first_factor' });
      const factors = (v.supportedFirstFactors ?? []) as unknown as { strategy: string; phoneNumberId?: string }[];
      const pick = factors.find((f) => f.strategy === 'phone_code' && f.phoneNumberId === phone.id) ?? factors.find((f) => f.strategy === 'phone_code');
      if (!pick) throw new Error('SMS codes are not switched on for this app yet. Please contact support.');
      await (sessionRef.current ?? s).prepareFirstFactorVerification(pick as never);
      setSent(true);
      setWait(45);
    } catch (e) {
      setError(e instanceof Error && !('errors' in e) ? e.message : clerkErrorMessage(e));
    } finally {
      setSending(false);
    }
  }, [phone]);

  // Send a code as soon as the sheet opens; start clean each time.
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => { setCode(''); setError(null); setSent(false); void send(); }, 0);
    return () => clearTimeout(t);
  }, [visible, send]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const confirm = async (value = code) => {
    const s = sessionRef.current;
    if (!s || value.trim().length < 6) return;
    setChecking(true);
    setError(null);
    try {
      const res = await s.attemptFirstFactorVerification({ strategy: 'phone_code', code: value.trim() } as never);
      if (res.status === 'complete') onVerified();
      else setError('One more step is needed for this account. Sign out, sign in again, then retry.');
    } catch (e) {
      setError(clerkErrorMessage(e));
      setCode('');
    } finally {
      setChecking(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Confirm with your phone">
      <View style={{ gap: 14 }}>
        <Text muted>
          {phone ? `We ${sent ? 'sent' : 'are sending'} a 6-digit code to ${maskPhone(phone.phoneNumber)}.` : 'Add and verify your phone number first.'}
        </Text>
        <OtpInput value={code} onChange={setCode} onComplete={(v) => void confirm(v)} error={!!error} disabled={checking || !sent} />
        {error && <Text color={c.danger} accessibilityRole="alert">{error}</Text>}
        <Pressable onPress={() => void send()} disabled={sending || wait > 0} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: 4, opacity: sending || wait > 0 ? 0.5 : 1 }}>
          <Text color={wait > 0 ? c.textMuted : c.primary} style={{ fontWeight: '600' }}>
            {sending ? 'Sending the code…' : wait > 0 ? `Resend code in 0:${String(wait).padStart(2, '0')}` : 'Send a new code'}
          </Text>
        </Pressable>
        <Button title={`Confirm & withdraw ${amountLabel}`} loading={checking} disabled={!sent || code.trim().length < 6} onPress={() => void confirm()}
          style={{ backgroundColor: '#22C55E' }} />
        <Button title="Cancel" variant="ghost" onPress={onClose} />
      </View>
    </Sheet>
  );
}
