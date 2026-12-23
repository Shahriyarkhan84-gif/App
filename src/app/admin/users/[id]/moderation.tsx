import { useLocalSearchParams } from 'expo-router';

import { UserModerationPage } from '@/components/admin/UserDetailPages';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';
import { ForceGoldenHour } from '@/lib/theme';

/** Users → user-detail Moderation actions page, admin console (page-split Option 1, 19 Dec 2026). */
export default function AdminUserModerationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!portalsInApp) return <PortalOnWeb portal="admin" />;
  return (
    <ForceGoldenHour.Provider value>
      <StaffTwoStepGate portal="admin console"><UserModerationPage variant="admin" userId={id} /></StaffTwoStepGate>
    </ForceGoldenHour.Provider>
  );
}
