import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PENDING_TASK_MESSAGE, useLastAuthMethod, useSSOSignIn } from '@/components/AuthForm';
import { FadeIn, Float, PressScale } from '@/components/Motion';
import { Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { COVER_NAMES, COVERS } from '@/lib/covers';
import { fonts, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * First screen when signed out: a dimmed wall of Zynalive covers (the app waiting behind), the
 * logo and wordmark, then big sign-in buttons (Google, email, Apple on iOS/web) with a "Last used"
 * tag, an OR row of round buttons (new account, forgot password) and the 18+ terms line.
 */
/** Staff portals (admin./agency./reseller.) have no sign-up: they open the sign-in page. */
export default function WelcomeScreenGate() {
  const portal = usePortalHost();
  if (portal) return <Redirect href="/sign-in" />;
  return <WelcomeScreen />;
}

function WelcomeScreen() {
  const { c } = useTheme();
  // sso-callback.tsx bounces here with ?notice=sso_timeout when Google/Apple sign-in opened the
  // browser but never came back with a session, so the reason is visible.
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const [error, setError] = useState<string | null>(
    notice === 'sso_timeout' ? "Sign-in didn't finish. Please try again." : notice === 'pending_task' ? PENDING_TASK_MESSAGE : null,
  );
  const { start, pending } = useSSOSignIn(setError);
  const last = useLastAuthMethod();
  const showApple = Platform.OS !== 'android';

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar style="light" />
      <CoverWall />
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 28, maxWidth: 460, width: '100%', alignSelf: 'center' }}>
          <FadeIn from={-16} style={{ alignItems: 'center', gap: 10 }}>
            <Float>
              <Image source={require('../../../assets/splash-icon.png')} style={{ width: 112, height: 112 }} contentFit="contain" accessible={false} />
            </Float>
            <Text accessibilityRole="header" accessibilityLabel={brand.name} color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 34, lineHeight: 40 }}>
              {brand.wordmark[0]}<Text color={c.primary} style={{ fontFamily: fonts.brand, fontSize: 34, lineHeight: 40 }}>{brand.wordmark[1]}</Text>
            </Text>
            <Text color="rgba(255,255,255,0.75)" style={{ fontFamily: fonts.medium, letterSpacing: 1.5, fontSize: 12 }}>{brand.tagline.toUpperCase()}</Text>
          </FadeIn>

          <FadeIn delay={200}>
            <Text color="#FFFFFF" style={{ textAlign: 'center', fontSize: 18, lineHeight: 26, marginTop: 34, marginBottom: 22 }}>
              Sign in to go live, chat and send gifts
            </Text>
          </FadeIn>

          <FadeIn delay={300} style={{ gap: 16 }}>
            <PillButton label="Continue with Google" lastUsed={last === 'oauth_google'} loading={pending === 'oauth_google'} onPress={() => start('oauth_google')}
              icon={<Ionicons name="logo-google" size={22} color="#4285F4" />} />
            <PillButton label="Continue with email" primary lastUsed={last === 'email'} onPress={() => router.push('/sign-in')}
              icon={<Ionicons name="mail" size={22} color={c.primaryText} />} />
            {showApple && (
              <PillButton label="Continue with Apple" lastUsed={last === 'oauth_apple'} loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')}
                icon={<Ionicons name="logo-apple" size={24} color="#000000" />} />
            )}
          </FadeIn>

          {error && (
            <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: 14, padding: 12, borderRadius: 14, backgroundColor: 'rgba(248,113,113,0.15)' }}>
              <Text color={c.danger}>{error}</Text>
            </View>
          )}

          <FadeIn delay={420}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 30, marginHorizontal: 40 }}>
              <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.3)' }} />
              <Text color="rgba(255,255,255,0.6)">OR</Text>
              <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.3)' }} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 40, marginTop: 20 }}>
              <RoundButton icon="person-add" label="New account" color="#818CF8" onPress={() => router.push('/sign-up')} />
              <RoundButton icon="key" label="Forgot password" color="#F59E0B" onPress={() => router.push('/forgot-password')} />
            </View>
          </FadeIn>

          <FadeIn delay={520}>
            <Text color="rgba(255,255,255,0.6)" style={{ textAlign: 'center', marginTop: 30, fontSize: 13, lineHeight: 19 }}>
              By signing in you confirm you are at least 18 years old and agree to our{' '}
              <Text color={c.primary} style={{ fontSize: 13, fontFamily: fonts.bold }} accessibilityRole="link" onPress={() => router.push('/terms')}>Terms</Text>
              {' '}and{' '}
              <Text color={c.primary} style={{ fontSize: 13, fontFamily: fonts.bold }} accessibilityRole="link" onPress={() => router.push('/privacy')}>Privacy Policy</Text>.
            </Text>
          </FadeIn>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** Big rounded button: white for Google/Apple, the Aurora gradient for email. */
function PillButton({ label, icon, onPress, primary, lastUsed, loading }: {
  label: string; icon: ReactNode; onPress: () => void; primary?: boolean; lastUsed?: boolean; loading?: boolean;
}) {
  const { c } = useTheme();
  const inner = (
    <View style={{ minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}>
      <View style={{ position: 'absolute', left: 22 }}>{icon}</View>
      {loading ? <ActivityIndicator color={primary ? c.primaryText : '#111827'} />
        : <Text style={{ fontSize: 17, fontFamily: fonts.bold }} color={primary ? c.primaryText : '#111827'}>{label}</Text>}
    </View>
  );
  return (
    <PressScale onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={`${label}${lastUsed ? ', last used' : ''}`}>
      {primary ? (
        <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 29 }}>{inner}</LinearGradient>
      ) : (
        <View style={{ borderRadius: 29, backgroundColor: '#FFFFFF' }}>{inner}</View>
      )}
      {lastUsed && (
        <View style={{ position: 'absolute', right: 10, top: -12, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: '#FBBF24', borderWidth: 2, borderColor: '#FFFFFF' }}>
          <Text style={{ fontSize: 12, fontFamily: fonts.bold }} color="#3B2600">Last used</Text>
        </View>
      )}
    </PressScale>
  );
}

function RoundButton({ icon, label, color, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: color }}>
        <Ionicons name={icon} size={26} color="#FFFFFF" />
      </View>
      <Text color="rgba(255,255,255,0.8)" style={{ fontSize: 12 }}>{label}</Text>
    </PressScale>
  );
}

/** Zynalive's own covers in two columns, dimmed: the app waiting behind the sign-in. */
function CoverWall() {
  return (
    <View style={StyleSheet.absoluteFill} accessible={false} pointerEvents="none">
      <View style={{ flex: 1, flexDirection: 'row', gap: 10, padding: 10, opacity: 0.55 }}>
        {[0, 1].map((col) => (
          <View key={col} style={{ flex: 1, gap: 10, marginTop: col ? 60 : 0 }}>
            {COVER_NAMES.filter((_, i) => i % 2 === col).map((n) => (
              <Image key={n} source={COVERS[n]} style={{ width: '100%', aspectRatio: 0.78, borderRadius: 18 }} contentFit="cover" />
            ))}
          </View>
        ))}
      </View>
      <LinearGradient colors={['rgba(7,11,20,0.78)', 'rgba(7,11,20,0.9)', 'rgba(7,11,20,0.97)']} style={StyleSheet.absoluteFill} />
    </View>
  );
}
