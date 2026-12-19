import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LogoTile, PENDING_TASK_MESSAGE, useLastAuthMethod, useSSOSignIn } from '@/components/AuthForm';
import { Burst, Drift, FadeIn, Float, PressScale, useReduceMotion } from '@/components/Motion';
import { GlassPanel, Text, Wordmark } from '@/components/ui';
import { brand } from '@/lib/brand';
import { fonts, ForceDark, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * First screen when signed out (owner, 20 Nov 2026: the reference's layout on the D4 live-card
 * background; "more pages, not one page"): logo and wordmark, big sign-in pills (Google, email,
 * Apple on iOS and web) with a
 * "Last used" tag, an OR row of round buttons (phone, ID; forgot password is on the email page) and the 18+ line.
 * Staff portals (admin./agency./reseller.) have no sign-up: they open the sign-in page.
 *
 * "Cinematic ambient background" (owner's pick, Option 3 of the onboarding-flow redesign round,
 * 19 Dec 2026): a slow-drifting aurora behind a frosted glass card. The card reveals the sign-in
 * pills with a height-expand (not a hard cut) once the logo has faded in, and each pill leaves a
 * soft glow burst on press. All motion freezes under Reduce Motion.
 *
 * Forced dark (`ForceDark`, same as svip.tsx/resellers.tsx): the brand's default *light* look has
 * no aurora glow colors to drift, so without this the ambient background would be invisible for
 * most visitors. This matches the dark-palette-for-sign-in intent already noted on `ForceDark`.
 */
export default function WelcomeScreenGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return (
    <ForceDark.Provider value>
      <WelcomeScreen />
    </ForceDark.Provider>
  );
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
      <LinearGradient pointerEvents="none" colors={c.sky} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      {c.aurora && <AmbientDrift colors={c.aurora} />}
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 28, maxWidth: 460, width: '100%', alignSelf: 'center' }}>
          <GlassPanel radius={28} style={{ padding: 22 }}>
            <FadeIn from={-16} style={{ alignItems: 'center', gap: 10, marginBottom: 22 }}>
              <Float>
                <LogoTile size={96} />
              </Float>
              <View accessibilityRole="header" accessibilityLabel={brand.name}>
                <Wordmark size={34} color={c.text} accent={c.primary} />
              </View>
              <Text color={c.textMuted} style={{ textAlign: 'center', fontSize: 15, lineHeight: 22, maxWidth: 300 }}>{brand.tagline}</Text>
            </FadeIn>

            <Reveal delay={420}>
              <View style={{ gap: 12 }}>
                <PillButton label="Continue with email" primary lastUsed={last === 'email'} onPress={() => router.push('/sign-in')}
                  icon={<Ionicons name="mail" size={20} color={c.primaryText} />} />
                <PillButton label="Continue with Google" lastUsed={last === 'oauth_google'} loading={pending === 'oauth_google'} onPress={() => start('oauth_google')}
                  icon={<Ionicons name="logo-google" size={20} color="#4285F4" />} />
                {showApple && (
                  <PillButton label="Continue with Apple" lastUsed={last === 'oauth_apple'} loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')}
                    icon={<Ionicons name="logo-apple" size={22} color={c.text} />} />
                )}
                {/* Phone is optional: one more way in, never required (owner, 20 Nov 2026). */}
                <PillButton label="Continue with phone" lastUsed={last === 'phone'} onPress={() => router.push('/phone')}
                  icon={<Ionicons name="call" size={20} color={c.text} />} />
                {/* Sign in with Zynalive ID + password (owner, 21 Nov 2026). */}
                <PillButton label="Sign in with Zynalive ID" lastUsed={last === 'id'} onPress={() => router.push('/id-login')}
                  icon={<Ionicons name="person" size={20} color={c.text} />} />
              </View>
            </Reveal>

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
          </GlassPanel>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** Three slow-drifting glow blobs behind the glass card (Option 3's "ambient gradient mesh"). Static under Reduce Motion. */
function AmbientDrift({ colors: [violet, cyan, magenta] }: { colors: readonly [string, string, string] }) {
  const blob = (color: string, size: number): ReactNode => <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Drift dx={30} dy={20} period={11000} style={{ position: 'absolute', top: -70, left: -70 }}>{blob(violet, 260)}</Drift>
      <Drift dx={-24} dy={26} period={13000} delay={1200} style={{ position: 'absolute', top: 60, right: -90 }}>{blob(cyan, 220)}</Drift>
      <Drift dx={20} dy={-18} period={9500} delay={600} style={{ position: 'absolute', bottom: -110, left: '20%' }}>{blob(magenta, 280)}</Drift>
    </View>
  );
}

/** Expands from 0 to its natural height once, fading in with it ("the card expands" reveal). Jumps straight to full height under Reduce Motion. */
function Reveal({ delay = 0, children }: { delay?: number; children: ReactNode }) {
  const reduce = useReduceMotion();
  const [measured, setMeasured] = useState<number | null>(null);
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (measured == null) return;
    if (reduce) {
      v.setValue(1);
      return;
    }
    const anim = Animated.timing(v, { toValue: 1, duration: 520, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [measured, v, delay, reduce]);
  return (
    <Animated.View style={{ height: measured == null ? undefined : v.interpolate({ inputRange: [0, 1], outputRange: [0, measured] }), opacity: measured == null ? 0 : v, overflow: 'hidden' }}>
      <View onLayout={(e) => setMeasured((h) => h ?? e.nativeEvent.layout.height)}>
        {children}
      </View>
    </Animated.View>
  );
}

/** Big pill button: coral gradient for the main way in, cream for the others (Figma B). */
function PillButton({ label, icon, onPress, primary, lastUsed, loading }: {
  label: string; icon: ReactNode; onPress: () => void; primary?: boolean; lastUsed?: boolean; loading?: boolean;
}) {
  const { c } = useTheme();
  const [burst, setBurst] = useState(0);
  const inner = (
    <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 22 }}>
      {loading ? <ActivityIndicator color={primary ? c.primaryText : c.text} />
        : <>{icon}<Text style={{ fontSize: 16, fontFamily: fonts.bold }} color={primary ? c.primaryText : c.text}>{label}</Text></>}
    </View>
  );
  return (
    <PressScale onPress={onPress} onPressIn={() => setBurst((n) => n + 1)} disabled={loading} accessibilityRole="button" accessibilityLabel={`${label}${lastUsed ? ', last used' : ''}`}>
      {primary ? (
        <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 999, overflow: 'hidden' }}>{inner}<Burst trigger={burst} color="rgba(255,255,255,0.5)" /></LinearGradient>
      ) : (
        <View style={{ borderRadius: 999, backgroundColor: c.violetSurface, overflow: 'hidden' }}>{inner}<Burst trigger={burst} color={c.glow} /></View>
      )}
      {lastUsed && (
        <View style={{ position: 'absolute', right: 14, top: -10, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, backgroundColor: c.gold, borderWidth: 2, borderColor: c.background }}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bold }} color={c.onGold}>Last used</Text>
        </View>
      )}
    </PressScale>
  );
}
