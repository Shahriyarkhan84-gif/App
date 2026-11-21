import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PENDING_TASK_MESSAGE, useLastAuthMethod, useSSOSignIn } from '@/components/AuthForm';
import { LiveCardWall, WALL_BG } from '@/components/LiveCardWall';
import { FadeIn, Float, PressScale } from '@/components/Motion';
import { Text, Wordmark } from '@/components/ui';
import { brand } from '@/lib/brand';
import { fonts, ForceDark, useTheme } from '@/lib/theme';
import { usePortalHost } from '@/lib/usePortalHost';

/**
 * First screen when signed out (owner, 20 Nov 2026: the reference's layout on the D4 live-card
 * background; "more pages, not one page"): logo and wordmark, big sign-in pills (Google, email,
 * Apple on iOS and web) with a
 * "Last used" tag, an OR row of round buttons (phone, ID, forgot password) and the 18+ line.
 * Staff portals (admin./agency./reseller.) have no sign-up: they open the sign-in page.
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
  const { c } = useTheme();
  // sso-callback.tsx bounces here with ?notice= when Google/Apple sign-in never came back with a session.
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const [error, setError] = useState<string | null>(
    notice === 'sso_timeout' ? "Sign-in didn't finish. Please try again." : notice === 'pending_task' ? PENDING_TASK_MESSAGE : null,
  );
  const { start, pending } = useSSOSignIn(setError);
  const last = useLastAuthMethod();
  const showApple = Platform.OS !== 'android';

  return (
    <View style={{ flex: 1, backgroundColor: WALL_BG }}>
      <StatusBar style="light" />
      <LiveCardWall veil="loading" />
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 28, maxWidth: 460, width: '100%', alignSelf: 'center' }}>
          <FadeIn from={-16} style={{ alignItems: 'center', gap: 10 }}>
            <Float>
              <View style={{ width: 96, height: 96, borderRadius: 24, shadowColor: '#38BDF8', shadowOpacity: 0.7, shadowRadius: 30, shadowOffset: { width: 0, height: 0 } }}>
                <Image source={require('../../../assets/icon.png')} style={{ width: 96, height: 96, borderRadius: 24 }} contentFit="cover" accessible={false} />
              </View>
            </Float>
            <View accessibilityRole="header" accessibilityLabel={brand.name}>
              <Wordmark size={34} color="#FFFFFF" accent="#5EEAD4" />
            </View>
            <Text color="rgba(255,255,255,0.75)" style={{ fontFamily: fonts.medium, letterSpacing: 1.5, fontSize: 12, textAlign: 'center', lineHeight: 18 }}>{brand.tagline.toUpperCase()}</Text>
          </FadeIn>

          <FadeIn delay={200}>
            <Text color="#FFFFFF" style={{ textAlign: 'center', fontSize: 18, lineHeight: 26, marginTop: 30, marginBottom: 22 }}>
              Sign in to go live, chat and send gifts
            </Text>
          </FadeIn>

          <FadeIn delay={300} style={{ gap: 16 }}>
            <PillButton label="Sign in with Google" lastUsed={last === 'oauth_google'} loading={pending === 'oauth_google'} onPress={() => start('oauth_google')}
              icon={<Ionicons name="logo-google" size={22} color="#4285F4" />} />
            <PillButton label="Sign in with Email" primary lastUsed={last === 'email'} onPress={() => router.push('/sign-in')}
              icon={<Ionicons name="mail" size={22} color="#FFFFFF" />} />
            {showApple && (
              <PillButton label="Sign in with Apple" lastUsed={last === 'oauth_apple'} loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')}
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
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 20 }}>
              {/* Phone is optional: one more way in, never required (owner, 20–21 Nov 2026: a round icon in place of New account). */}
              <RoundButton icon="phone-portrait" label="Phone" color="#14B8A6" lastUsed={last === 'phone'} onPress={() => router.push('/phone')} />
              {/* Sign in with Zynalive ID + password (owner, 21 Nov 2026). */}
              <RoundButton icon="id-card" label="ID" color="#2563EB" lastUsed={last === 'id'} onPress={() => router.push('/id-login')} />
              <RoundButton icon="key" label="Forgot password" color="#F59E0B" onPress={() => router.push('/forgot-password')} />
            </View>
          </FadeIn>

          <FadeIn delay={520}>
            <Text color="rgba(255,255,255,0.6)" style={{ marginTop: 30, fontSize: 13, lineHeight: 19 }}>
              When you sign in, you confirm you are at least 18 years old and agree to our{' '}
              <Text color="#5EEAD4" style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => router.push('/terms')}>Terms of use</Text>
              {' '}and{' '}
              <Text color="#5EEAD4" style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => router.push('/privacy')}>Privacy Policy</Text>.
            </Text>
          </FadeIn>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** Big rounded button: white for Google / Apple, Zynalive teal for email (the reference's coloured middle pill). */
function PillButton({ label, icon, onPress, primary, lastUsed, loading }: {
  label: string; icon: ReactNode; onPress: () => void; primary?: boolean; lastUsed?: boolean; loading?: boolean;
}) {
  const inner = (
    <View style={{ minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}>
      <View style={{ position: 'absolute', left: 22 }}>{icon}</View>
      {loading ? <ActivityIndicator color={primary ? '#FFFFFF' : '#111827'} />
        : <Text style={{ fontSize: 17, fontFamily: fonts.bold }} color={primary ? '#FFFFFF' : '#111827'}>{label}</Text>}
    </View>
  );
  return (
    <PressScale onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={`${label}${lastUsed ? ', last used' : ''}`}>
      {primary ? (
        <LinearGradient colors={['#2DD4BF', '#14B8A6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 29 }}>{inner}</LinearGradient>
      ) : (
        <View style={{ borderRadius: 29, backgroundColor: '#FFFFFF' }}>{inner}</View>
      )}
      {lastUsed && (
        <View style={{ position: 'absolute', right: 10, top: -12, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: '#FBBF24', borderWidth: 2, borderColor: '#FFFFFF' }}>
          <Text style={{ fontSize: 12, fontFamily: fonts.bold }} color="#3B2600">Last used</Text>
        </View>
      )}
    </PressScale>
  );
}

function RoundButton({ icon, label, color, onPress, lastUsed }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; onPress: () => void; lastUsed?: boolean }) {
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}${lastUsed ? ', last used' : ''}`} style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: color }}>
        <Ionicons name={icon} size={26} color="#FFFFFF" />
      </View>
      {lastUsed && (
        <View style={{ position: 'absolute', top: -10, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, backgroundColor: '#FBBF24', borderWidth: 1.5, borderColor: '#FFFFFF' }}>
          <Text style={{ fontSize: 10, fontFamily: fonts.bold }} color="#3B2600">Last used</Text>
        </View>
      )}
      <Text color="rgba(255,255,255,0.8)" style={{ fontSize: 12 }}>{label}</Text>
    </PressScale>
  );
}
