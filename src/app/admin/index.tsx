import { AdminConsole } from '@/components/admin/AdminConsole';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';
import { ForceDark } from '@/lib/theme';

/**
 * Admin console (admin.zynalive.com; Figma "Admin console · admin.zynalive.com"; design "C · Big tiles", 24
 * Dec 2026). Web only: the phone app links out to it. The owner console (h1.zynalive.com,
 * src/app/owner/index.tsx) is the same console plus owner-only sections — see
 * components/admin/AdminConsole.tsx.
 */
export default function AdminScreen() {
  if (!portalsInApp) return <PortalOnWeb portal="admin" />;
  return (
    <ForceDark.Provider value>
      <StaffTwoStepGate portal="admin console"><AdminConsole variant="admin" /></StaffTwoStepGate>
    </ForceDark.Provider>
  );
}
