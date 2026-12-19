import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LogoTile, PENDING_TASK_MESSAGE, useLastAuthMethod, useSSOSignIn } from '@/components/AuthForm';
import { FadeIn, Float, PressScale, RiseIn, stagger } from '@/components/Motion';
import { Text, Wordmark } from '@/components/ui';
import { brand } from '@/lib/brand';
import { fonts, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * First screen when signed out (owner, 20 Nov 2026: the reference's layout on the D4 live-card
 * background; "more pages, not one page"): logo and wordmark, big sign-in pills (Google, email,
 * Apple on iOS and web) with a
 * "Last used" tag, an OR row of round buttons (phone, ID; forgot password is on the email page) and the 18+ line.
 * Staff portals (admin./agency./reseller.) have no sign-up: they open the sign-in page.
 *
 * "Staggered cascade" (owner's pick, Option 1 of the onboarding-flow redesign round, 19 Dec 2026):
 * same layout as before, just richer timed entrance motion — the logo/wordmark fade+float in first,
 * then each sign-in pill rises in with a soft spring bounce ~60ms apart (`RiseIn` + `stagger`).
 */
export default function WelcomeScreenGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return <WelcomeScreen />;
}

function WelcomeScreen() {
  const { c, scheme } = useTheme();
  // sso-callback.tsx bounces here with ?notice= when Google/Apple sign-in never came back with a session.
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const [error, setError] = useState<string | null>(
    notice === 'sso_timeout' ? "Sign-in didn't finish. Please try again." : notice === 'pending_task' ? PENDING_TASK_MESSAGE : null,
  );
  const { start, pending } = useSSOSignIn(setError);
  const last = useLastAuthMethod();
  const showApple = Platform.OS !== 'android';

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <LinearGradient pointerEvents="none" colors={c.sky} locations={[0, 0.5, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 420 }} />
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 28, maxWidth: 460, width: '100%', alignSelf: 'center' }}>
          <FadeIn from={-16} style={{ alignItems: 'center', gap: 10, marginBottom: 36 }}>
            <Float>
              <LogoTile size={96} />
            </Float>
            <View accessibilityRole="header" accessibilityLabel={brand.name}>
              <Wordmark size={34} color={c.text} accent={c.primary} />
            </View>
            <Text color={c.textMuted} style={{ textAlign: 'center', fontSize: 15, lineHeight: 22, maxWidth: 300 }}>{brand.tagline}</Text>
          </FadeIn>

          <View style={{ gap: 12 }}>
            <RiseIn delay={300 + stagger(0)}>
              <PillButton label="Continue with email" primary lastUsed={last === 'email'} onPress={() => router.push('/sign-in')}
                icon={<Ionicons name="mail" size={20} color={c.primaryText} />} />
            </RiseIn>
            <RiseIn delay={300 + stagger(1)}>
              <PillButton label="Continue with Google" lastUsed={last === 'oauth_google'} loading={pending === 'oauth_google'} onPress={() => start('oauth_google')}
                icon={<Ionicons name="logo-google" size={20} color="#4285F4" />} />
            </RiseIn>
            {showApple && (
              <RiseIn delay={300 + stagger(2)}>
                <PillButton label="Continue with Apple" lastUsed={last === 'oauth_apple'} loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')}
                  icon={<Ionicons name="logo-apple" size={22} color={c.text} />} />
              </RiseIn>
            )}
            {/* Phone is optional: one more way in, never required (owner, 20 Nov 2026). */}
            <RiseIn delay={300 + stagger(showApple ? 3 : 2)}>
              <PillButton label="Continue with phone" lastUsed={last === 'phone'} onPress={() => router.push('/phone')}
                icon={<Ionicons name="call" size={20} color={c.text} />} />
            </RiseIn>
            {/* Sign in with Zynalive ID + password (owner, 21 Nov 2026). */}
            <RiseIn delay={300 + stagger(showApple ? 4 : 3)}>
              <PillButton label="Sign in with Zynalive ID" lastUsed={last === 'id'} onPress={() => router.push('/id-login')}
                icon={<Ionicons name="person" size={20} color={c.text} />} />
            </RiseIn>
          </View>

          {error && (
            <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: 14, padding: 12, borderRadius: 16, backgroundColor: `${c.danger}1F` }}>
              <Text color={c.danger}>{error}</Text>
            </View>
          )}

          <FadeIn delay={620}>
            <Text color={c.textMuted} style={{ marginTop: 22, fontSize: 13, lineHeight: 19 }}>
              When you sign in, you confirm you are at least 18 years old and agree to our{' '}
              <Text color={c.primary} style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => router.push('/terms')}>Terms of use</Text>
              {' '}and{' '}
              <Text color={c.primary} style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => router.push('/privacy')}>Privacy Policy</Text>.
            </Text>
          </FadeIn>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** Big pill button: coral gradient for the main way in, cream for the others (Figma B). */
function PillButton({ label, icon, onPress, primary, lastUsed, loading }: {
  label: string; icon: ReactNode; onPress: () => void; primary?: boolean; lastUsed?: boolean; loading?: boolean;
}) {
  const { c } = useTheme();
  const inner = (
    <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 22 }}>
      {loading ? <ActivityIndicator color={primary ? c.primaryText : c.text} />
        : <>{icon}<Text style={{ fontSize: 16, fontFamily: fonts.bold }} color={primary ? c.primaryText : c.text}>{label}</Text></>}
    </View>
  );
  return (
    <PressScale onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={`${label}${lastUsed ? ', last used' : ''}`}>
      {primary ? (
        <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 999 }}>{inner}</LinearGradient>
      ) : (
        <View style={{ borderRadius: 999, backgroundColor: c.violetSurface }}>{inner}</View>
      )}
      {lastUsed && (
        <View style={{ position: 'absolute', right: 14, top: -10, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, backgroundColor: c.gold, borderWidth: 2, borderColor: c.background }}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bold }} color={c.onGold}>Last used</Text>
        </View>
      )}
    </PressScale>
  );
}
