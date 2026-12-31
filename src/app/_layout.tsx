import '@/lib/livekit';

import { BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque/800ExtraBold';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { ClerkProvider, useAuth, useUser } from '@clerk/clerk-expo';
import { resourceCache } from '@clerk/clerk-expo/resource-cache';
import { tokenCache } from '@clerk/clerk-expo/token-cache';
import { useFonts } from 'expo-font';
import { router, Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { PostHogProvider, usePostHog } from '@/lib/posthog';
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';

import { useAutoUpdate } from '@/lib/updates';
import { UpdateReminder } from '@/components/UpdateReminder';
import { NoticeHost } from '@/components/NoticeHost';
import { ConfirmHost } from '@/components/ConfirmHost';
import { LaunchScreen } from '@/components/LaunchScreen';
import { Text } from '@/components/ui';
import { hasFeature, U } from '@/lib/brand';
import { analyticsAllowed, ANALYTICS_DEFAULT_ON, useAnalyticsConsent } from '@/lib/consent';
import { env, missingRequiredEnv } from '@/lib/env';
import { loadCacheFor } from '@/lib/hooks';
import { AppI18n } from '@/lib/i18n/AppI18n';
import { ProfileProvider, useProfile } from '@/lib/profile';
import { useClaimInviteCode } from '@/lib/referral';
import { initSentry, Sentry } from '@/lib/sentry';
import { useStaffAuthSession } from '@/lib/staffAuth';
import { subdomainHome } from '@/lib/subdomain';
import { usePushNotifications } from '@/lib/push';
import { cleanReloadMarker } from '@/lib/staleChunk';
import { SupabaseProvider, useSupabase } from '@/lib/supabase';
import { useIsDark, fonts, useTheme } from '@/lib/theme';

// After an automatic "new version" reload, tidy the address bar (drops the `_v=` marker).
if (Platform.OS === 'web') cleanReloadMarker();

initSentry();
// Keep the native logo splash up until fonts are ready, then hand over to <LaunchScreen />.
void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 300 });

/**
 * Shows the branded loading page only while Clerk restores the session and this account's saved
 * screens load from the phone (capped at half a second). Clerk's resource cache (ClerkProvider
 * below) lets a returning user's session load from the phone instead of the network, so reopening
 * the app goes straight to Home, showing the last feed while the fresh one loads.
 *
 * Also waits for the staff/Supabase-Auth session to resolve (28 Dec 2026 migration) before handing
 * off to <RootNavigator> -- otherwise a Supabase-Auth-only staff account (no Clerk session) could
 * render one frame with `isLoaded` true and no session yet, which previously had no effect here but
 * now matters since RootNavigator's guard also looks at this session (see "staffSignedIn" below).
 */
function LaunchGate({ children }: { children: ReactNode }) {
  const { isLoaded, userId } = useAuth();
  const { isLoaded: staffAuthLoaded } = useStaffAuthSession();
  const want = userId ?? null;
  const [cacheFor, setCacheFor] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isLoaded) return;
    let cancelled = false;
    void Promise.race([loadCacheFor(want), new Promise((r) => setTimeout(r, 500))]).finally(() => {
      if (!cancelled) setCacheFor(want);
    });
    return () => {
      cancelled = true;
    };
  }, [isLoaded, want]);
  // A different account (or sign-out) unmounts the screens until its own cache is in place.
  if (!isLoaded || !staffAuthLoaded || cacheFor !== want) return <LaunchScreen />;
  return <>{children}</>;
}

function Analytics({ children }: { children: ReactNode }) {
  if (!env.posthogKey) return <>{children}</>;
  return (
    <PostHogProvider
      apiKey={env.posthogKey}
      // Web waits for the cookie banner; the phone app has an off switch (src/lib/consent.ts).
      options={{ host: env.posthogHost, defaultOptIn: ANALYTICS_DEFAULT_ON }}
      // Expo Router screens are tracked manually in <IdentityAndScreens />.
      autocapture={{ captureScreens: false, captureTouches: false }}
    >
      {children}
    </PostHogProvider>
  );
}

/** Keeps PostHog + Sentry identity in sync with Clerk and tracks screens. */
function IdentityAndScreens() {
  const posthog = usePostHog();
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const consent = useAnalyticsConsent();

  // Apply the analytics choice (again after sign-out, since reset() clears PostHog's own flag).
  useEffect(() => {
    if (!posthog || consent === undefined || isSignedIn === undefined) return;
    void (analyticsAllowed(consent) ? posthog.optIn() : posthog.optOut());
  }, [posthog, consent, isSignedIn]);

  useEffect(() => {
    if (isSignedIn && user) {
      posthog?.identify(user.id, { name: user.fullName ?? null });
      Sentry.setUser({ id: user.id });
    } else if (isSignedIn === false) {
      posthog?.reset();
      Sentry.setUser(null);
    }
    // The website at zynalive.com/ (site/pages/index.html) sends signed-in people straight to the app.
    if (Platform.OS === 'web' && isSignedIn !== undefined) {
      try {
        if (isSignedIn) globalThis.localStorage?.setItem('zl-signed-in', '1');
        else globalThis.localStorage?.removeItem('zl-signed-in');
      } catch {
        // Storage blocked (private mode): the website just shows its page.
      }
    }
  }, [isSignedIn, user, posthog]);

  useEffect(() => {
    posthog?.screen(pathname, { params: JSON.stringify(params) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return null;
}

/** On creator.zynalive.com / agency.zynalive.com, "/" (e.g. right after sign-in) opens that screen. */
function SubdomainHome() {
  const { isSignedIn: clerkSignedIn } = useAuth();
  // Same Supabase-Auth-staff-session gap as RootNavigator's guard: without this, a staff account
  // signed in only through Supabase Auth would land on the regular consumer Home feed on h1./admin.
  // instead of being sent to its portal.
  const { session: staffSession } = useStaffAuthSession();
  const isSignedIn = !!clerkSignedIn || !!staffSession;
  const pathname = usePathname();
  useEffect(() => {
    if (Platform.OS !== 'web' || !isSignedIn || pathname !== '/') return;
    const target = subdomainHome(globalThis.location?.hostname);
    if (target) router.replace(target);
  }, [isSignedIn, pathname]);
  return null;
}

/**
 * Birthday check: an account without a birthday (or under 18) goes to /onboarding until it's done.
 * Accounts on a database without the age column (age_check undefined) are never sent there.
 */
/** Phone notifications for the signed-in account (no-op on the website). */
function PushNotifications() {
  const { isSignedIn } = useAuth();
  usePushNotifications(useSupabase(), !!isSignedIn);
  return null;
}

/** Credits a remembered invite link to its inviter after sign-in (once). */
function ReferralClaim() {
  useClaimInviteCode();
  return null;
}

function AgeGate() {
  const { isSignedIn } = useAuth();
  const { profile } = useProfile();
  const pathname = usePathname();
  const needed = profile?.age_check === 'unknown' || profile?.age_check === 'minor';
  useEffect(() => {
    if (isSignedIn && needed && pathname !== '/onboarding') router.replace('/onboarding');
  }, [isSignedIn, needed, pathname]);
  return null;
}

/** A banned account is sent to /restricted instead of browsing the app read-only. */
function BannedGate() {
  const { isSignedIn } = useAuth();
  const { profile } = useProfile();
  const pathname = usePathname();
  const banned = profile?.status === 'banned';
  useEffect(() => {
    if (isSignedIn && banned && pathname !== '/restricted') router.replace('/restricted' as never);
  }, [isSignedIn, banned, pathname]);
  return null;
}

function RootNavigator() {
  const { isSignedIn: clerkSignedIn } = useAuth();
  // A staff account that moved to Supabase Auth (owner, 17 Dec 2026) has no Clerk session at all --
  // checking only `useAuth().isSignedIn` here meant the root guard never recognised it as signed
  // in. `router.replace('/')` after a real, successful Supabase-Auth sign-in (StaffSignIn.tsx) then
  // hit the `!isSignedIn` branch below, which only renders "(auth)" -- bouncing straight back to the
  // sign-in screen with no error, since nothing actually failed. Confirmed against real auth logs:
  // the account's password was accepted (repeated 200s on /token) every time this happened.
  const { session: staffSession } = useStaffAuthSession();
  const isSignedIn = !!clerkSignedIn || !!staffSession;
  const { c } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.sky[0] },
        headerTintColor: c.text,
        headerTitleStyle: { fontFamily: fonts.bold },
        contentStyle: { backgroundColor: c.background },
        headerShadowVisible: false,
        // Otherwise the back button is titled (and read out) after the previous route, e.g. "(tabs)".
        headerBackTitle: 'Back',
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Protected guard={!!isSignedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="restricted" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="live/[roomId]" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Protected guard={hasFeature('partyRooms')}>
          <Stack.Screen name="party/[roomId]" options={{ headerShown: false, animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Screen name="host/live" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="host/summary" options={{ title: 'Stream summary', headerBackVisible: false }} />
        <Stack.Screen name="host/dashboard" options={{ title: 'Creator Center' }} />
        <Stack.Screen name="host/history" options={{ title: 'Live history' }} />
        <Stack.Screen name="user/[id]" options={{ title: '' }} />
        <Stack.Screen name="chat/[userId]" options={{ title: 'Chat' }} />
        <Stack.Screen name="wallet" options={{ title: U.Spend }} />
        <Stack.Screen name="resellers" options={{ title: 'Official resellers' }} />
        <Stack.Screen name="reseller-center" options={{ title: 'Reseller center' }} />
        <Stack.Protected guard={hasFeature('frames')}>
          <Stack.Screen name="frames" options={{ title: 'Profile frames' }} />
        </Stack.Protected>
        <Stack.Protected guard={hasFeature('rankings')}>
          <Stack.Screen name="rankings" options={{ title: 'Rankings' }} />
        </Stack.Protected>
        <Stack.Screen name="delete-account" options={{ title: 'Delete account' }} />
        <Stack.Screen name="hosting" options={{ title: 'Creator Center · Verification' }} />
        <Stack.Screen name="join-agency" options={{ title: 'Join an agency' }} />
        <Stack.Screen name="agency-hub" options={{ title: 'Agency' }} />
        <Stack.Screen name="create-agency" options={{ title: 'Create an agency' }} />
        <Stack.Screen name="licences" options={{ title: 'Open-source licences' }} />
        <Stack.Screen name="my-data" options={{ title: 'Download my data' }} />
        <Stack.Screen name="verify-form" options={{ title: 'Verify with Didit' }} />
        <Stack.Screen name="earnings" options={{ title: U.Earn }} />
        <Stack.Screen name="withdrawal-records" options={{ title: 'Withdrawal records' }} />
        <Stack.Screen name="support" options={{ title: 'Help & feedback' }} />
        <Stack.Screen name="svip" options={{ title: 'VIP' }} />
        <Stack.Screen name="tasks" options={{ title: 'Task center' }} />
        <Stack.Screen name="fans" options={{ title: 'My fans' }} />
        <Stack.Screen name="level/index" options={{ title: 'Level' }} />
        <Stack.Screen name="referral" options={{ title: 'Invite friends' }} />
        <Stack.Screen name="level/wealth" options={{ title: 'Wealth Level', headerTitleAlign: 'center' }} />
        <Stack.Screen name="level/host" options={{ title: 'Host Level', headerTitleAlign: 'center' }} />
        <Stack.Screen name="connections" options={{ title: 'Friends & followers' }} />
        <Stack.Screen name="visitors" options={{ title: 'Visitors' }} />
        <Stack.Screen name="account/index" options={{ title: 'Account management' }} />
        <Stack.Screen name="account/email" options={{ title: 'Email' }} />
        <Stack.Screen name="account/phone" options={{ title: 'Phone number' }} />
        <Stack.Screen name="account/linked" options={{ title: 'Google & Apple' }} />
        <Stack.Screen name="account/password" options={{ title: 'Password' }} />
        <Stack.Screen name="account/two-step" options={{ title: 'Two-step verification' }} />
        <Stack.Screen name="account/devices" options={{ title: 'Device manager' }} />
        <Stack.Screen name="privacy-settings" options={{ title: 'Privacy' }} />
        <Stack.Screen name="blocked" options={{ title: 'Blocked accounts' }} />
        <Stack.Screen name="notification-settings" options={{ title: 'Notifications' }} />
        <Stack.Protected guard={hasFeature('frames')}>
          <Stack.Screen name="item-bag" options={{ title: 'Item bag' }} />
        </Stack.Protected>
        <Stack.Screen name="profile-edit" options={{ title: 'Edit profile', presentation: 'modal' }} />
        <Stack.Protected guard={hasFeature('agencies')}>
          <Stack.Screen name="agency" options={{ title: 'Agency portal' }} />
        </Stack.Protected>
        <Stack.Screen name="contributions/[id]" options={{ title: 'Contributions' }} />
        {/* AdminConsole now renders its own ConsoleTopNav (owner, 18 Dec 2026) — no native header, or it'd double up. */}
        <Stack.Screen name="admin/index" options={{ headerShown: false }} />
        <Stack.Screen name="owner/index" options={{ headerShown: false }} />
        {/* Users → user-detail pages (page-split Option 1, 19 Dec 2026) draw their own back-bar top row too. */}
        <Stack.Screen name="admin/users/[id]/index" options={{ headerShown: false }} />
        <Stack.Screen name="admin/users/[id]/moderation" options={{ headerShown: false }} />
        <Stack.Screen name="admin/users/[id]/owner-controls" options={{ headerShown: false }} />
        <Stack.Screen name="admin/users/[id]/history" options={{ headerShown: false }} />
        <Stack.Screen name="owner/users/[id]/index" options={{ headerShown: false }} />
        <Stack.Screen name="owner/users/[id]/moderation" options={{ headerShown: false }} />
        <Stack.Screen name="owner/users/[id]/owner-controls" options={{ headerShown: false }} />
        <Stack.Screen name="owner/users/[id]/history" options={{ headerShown: false }} />
        <Stack.Protected guard={hasFeature('videos')}>
          <Stack.Screen name="videos/index" options={{ title: 'Videos' }} />
        </Stack.Protected>
        <Stack.Protected guard={hasFeature('videos')}>
          <Stack.Screen name="videos/upload" options={{ title: 'My videos' }} />
        </Stack.Protected>
        <Stack.Protected guard={hasFeature('videos')}>
          <Stack.Screen name="videos/[id]" options={{ title: 'Video' }} />
        </Stack.Protected>
        <Stack.Protected guard={hasFeature('events')}>
          <Stack.Screen name="events/index" options={{ title: 'Events' }} />
        </Stack.Protected>
        <Stack.Protected guard={hasFeature('events')}>
          <Stack.Screen name="events/[id]" options={{ title: 'Event' }} />
        </Stack.Protected>
        <Stack.Screen name="menus" options={{ title: 'Menu styles' }} />
        {/* Its own LargeTitleHeader (iOS kit, 21 Dec 2026) replaces the native bar. */}
        <Stack.Screen name="settings" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!isSignedIn}>
        <Stack.Screen name="(auth)" options={{ headerShown: false, animation: 'fade' }} />
      </Stack.Protected>
      <Stack.Screen name="app" options={{ headerShown: false }} />
      <Stack.Screen name="checkout-return" options={{ headerShown: false }} />
      {/* Invite link zynalive.com/i/<ID>: works signed out (remembers the inviter, then sign up). */}
      <Stack.Screen name="i/[code]" options={{ headerShown: false }} />
      <Stack.Screen name="sso-callback" options={{ headerShown: false }} />
      {/* Public pages linked from the store listings; readable signed out. */}
      <Stack.Screen name="privacy" options={{ headerShown: false }} />
      <Stack.Screen name="terms" options={{ headerShown: false }} />
      <Stack.Screen name="account-deletion" options={{ headerShown: false }} />
    </Stack>
  );
}

function MissingConfig() {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.background, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text variant="h2">Configuration needed</Text>
      <Text muted>Copy .env.example to .env and set:</Text>
      <Text style={{ fontFamily: 'monospace' }}>{missingRequiredEnv.join('\n')}</Text>
    </View>
  );
}

function RootLayout() {
  const isDark = useIsDark();
  // New updates apply when the app opens or returns to the foreground (no double restart).
  useAutoUpdate();
  // A font that fails to load falls back to the system face; never block on it.
  const [fontsLoaded, fontError] = useFonts({ BricolageGrotesque_800ExtraBold, DMSans_400Regular, DMSans_500Medium, DMSans_700Bold });
  const fontsReady = fontsLoaded || !!fontError;
  useEffect(() => {
    if (fontsReady) SplashScreen.hide();
  }, [fontsReady]);
  // Same dark as the splash and the loading page, so nothing flashes light in between.
  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: '#000000' }} />;
  if (missingRequiredEnv.length > 0) return <MissingConfig />;
  return (
    <ClerkProvider publishableKey={env.clerkPublishableKey} tokenCache={tokenCache} __experimental_resourceCache={Platform.OS === 'web' ? undefined : resourceCache}>
      {/* The page's main landmark on the web (<main>); no effect on phones. */}
      <View role="main" style={{ flex: 1 }}>
      <LaunchGate>
        <SupabaseProvider>
          <ProfileProvider>
            <AppI18n>
              <Analytics>
                <IdentityAndScreens />
                <SubdomainHome />
                <AgeGate />
                <BannedGate />
                <ReferralClaim />
                <PushNotifications />
                <StatusBar style={isDark ? 'light' : 'dark'} />
                <RootNavigator />
                <UpdateReminder />
                <NoticeHost />
                <ConfirmHost />
              </Analytics>
            </AppI18n>
          </ProfileProvider>
        </SupabaseProvider>
      </LaunchGate>
      </View>
    </ClerkProvider>
  );
}

export default Sentry.wrap(RootLayout);

export { AppErrorBoundary as ErrorBoundary } from '@/components/AppErrorBoundary';
