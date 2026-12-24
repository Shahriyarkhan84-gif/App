import { AdminConsole } from '@/components/admin/AdminConsole';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';
import { ForceDark } from '@/lib/theme';

/**
 * Owner console (h1.zynalive.com; owner, 17 Dec 2026; design "C · Big tiles" since 24 Dec 2026). Every admin console section plus "Admins & staff" and "Security &
 * 2FA" on top, for the owner (OWNER_ADMIN) only — AdminConsole enforces that server-side-backed
 * check itself. Web only: the phone app links out to it, like every other staff portal.
 */
export default function OwnerScreen() {
  if (!portalsInApp) return <PortalOnWeb portal="owner" />;
  return (
    <ForceDark.Provider value>
      <StaffTwoStepGate portal="owner console">
        <AdminConsole variant="owner" />
      </StaffTwoStepGate>
    </ForceDark.Provider>
  );
}
