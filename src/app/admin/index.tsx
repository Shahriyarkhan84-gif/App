import { AdminConsole } from '@/components/admin/AdminConsole';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';

/**
 * Admin console (admin.zynalive.com; Figma "Admin console · admin.zynalive.com"). Web only: the
 * phone app links out to it. The owner console (h1.zynalive.com, src/app/owner/index.tsx) is the
 * same console plus owner-only sections — see components/admin/AdminConsole.tsx.
 */
export default function AdminScreen() {
  return portalsInApp ? <StaffTwoStepGate portal="admin console"><AdminConsole variant="admin" /></StaffTwoStepGate> : <PortalOnWeb portal="admin" />;
}
