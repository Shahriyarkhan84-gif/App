import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { StateView } from '@/components/StateView';
import { parseInviteCode, saveInviteCode } from '@/lib/referral';

/** Invite link zynalive.com/i/<ID>: remember the inviter, then open the app (sign up if needed). */
export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const n = parseInviteCode(code);
    void (n != null ? saveInviteCode(n) : Promise.resolve()).finally(() => setReady(true));
  }, [code]);
  return ready ? <Redirect href="/" /> : <StateView state={{ kind: 'loading' }} />;
}
