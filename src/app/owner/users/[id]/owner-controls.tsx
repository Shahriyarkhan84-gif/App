import { useLocalSearchParams } from 'expo-router';

import { UserOwnerControlsPage } from '@/components/admin/UserDetailPages';
import { PortalOnWeb } from '@/components/PortalOnWeb';
import { StaffTwoStepGate } from '@/components/StaffTwoStepGate';
import { portalsInApp } from '@/lib/portals';
import { ForceOwnerTheme } from '@/lib/theme';

/** Users → user-detail Owner controls page, owner console (page-split Option 1, 19 Dec 2026). */
export default function OwnerUserOwnerControlsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!portalsInApp) return <PortalOnWeb portal="owner" />;
  return (
    <ForceOwnerTheme.Provider value={true}>
      <StaffTwoStepGate portal="owner console">
        <UserOwnerControlsPage variant="owner" userId={id} />
      </StaffTwoStepGate>
    </ForceOwnerTheme.Provider>
  );
}
