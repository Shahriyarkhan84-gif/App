import { AdminConsole } from '@/components/admin/AdminConsole';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';
import { ForceGoldenHour } from '@/lib/theme';

/**
 * Admin console (admin.zynalive.com; Figma "Admin console · admin.zynalive.com"; Golden Hour, 23
 * Dec 2026). Web only: the phone app links out to it. The owner console (h1.zynalive.com,
 * src/app/owner/index.tsx) is the same console plus owner-only sections — see
 * components/admin/AdminConsole.tsx.
 */
export default function AdminScreen() {
  if (!portalsInApp) return <PortalOnWeb portal="admin" />;
  return (
    <ForceGoldenHour.Provider value>
      <StaffTwoStepGate portal="admin console"><AdminConsole variant="admin" /></StaffTwoStepGate>
    </ForceGoldenHour.Provider>
  );
}
