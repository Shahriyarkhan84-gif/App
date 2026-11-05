import { useAuth } from '@clerk/clerk-expo';

import { StateView } from '@/components/StateView';
import { Screen } from '@/components/ui';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * "This page isn't for your account". On the staff portal addresses (admin./agency./reseller.) it
 * offers Sign out, since that address has nothing else to show (the person could otherwise be stuck);
 * elsewhere (inside the app) it's a plain message.
 */
export function PortalNoAccess({ title, body, edges = [] }: { title: string; body: string; edges?: ('top' | 'bottom')[] }) {
  const portal = usePortalHost();
  const { signOut } = useAuth();
  return (
    <Screen edges={edges}>
      <StateView state={portal
        ? { kind: 'permission', title, body: `${body} You're signed in with an account that has no access here.`, onGrant: () => void signOut(), grantTitle: 'Sign out' }
        : { kind: 'disabled', title, body }} />
    </Screen>
  );
}
