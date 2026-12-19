import { useLocalSearchParams } from 'expo-router';

import { UserOwnerControlsPage } from '@/components/admin/UserDetailPages';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';

/** Users → user-detail Owner controls page, admin console (page-split Option 1, 19 Dec 2026). */
export default function AdminUserOwnerControlsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return portalsInApp
    ? <StaffTwoStepGate portal="admin console"><UserOwnerControlsPage variant="admin" userId={id} /></StaffTwoStepGate>
    : <PortalOnWeb portal="admin" />;
}
