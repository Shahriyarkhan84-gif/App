import { Stack } from 'expo-router';

import { ForceGoldenHour, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

// Signed-out users land on the welcome screen first.
export const unstable_settings = { initialRouteName: 'welcome' };

function AuthStack() {
  const { c } = useTheme();
  return (
    <Stack
      initialRouteName="welcome"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.background },
      }}
    />
  );
}

// Every consumer-app screen here (welcome, sign-in, phone, id-login, sign-up,
// forgot-password, complete-sign-up) always renders "Golden Hour" (see ForceGoldenHour),
// whatever the rest of the app's theme preset or dark-mode setting is. Staff portals
// (admin./agency./reseller.zynalive.com, also routed through sign-in.tsx) keep their own
// existing look — the redesign was never shown for those.
export default function AuthLayout() {
  const portal = usePortalHost();
  if (portal) return <AuthStack />;
  return (
    <ForceGoldenHour.Provider value>
      <AuthStack />
    </ForceGoldenHour.Provider>
  );
}
