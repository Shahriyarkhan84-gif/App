import { useLocalSearchParams } from 'expo-router';

import { UserOverviewPage } from '@/components/admin/UserDetailPages';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';
import { ForceGoldenHour } from '@/lib/theme';

/** Users → user-detail Overview page, admin console (page-split Option 1, 19 Dec 2026). See UserDetailPages.tsx. */
export default function AdminUserOverviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!portalsInApp) return <PortalOnWeb portal="admin" />;
  return (
    <ForceGoldenHour.Provider value>
      <StaffTwoStepGate portal="admin console"><UserOverviewPage variant="admin" userId={id} /></StaffTwoStepGate>
    </ForceGoldenHour.Provider>
  );
}
