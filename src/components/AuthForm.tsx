import { isClerkAPIResponseError, useAuth, useClerk, useSSO } from '@clerk/clerk-expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState, type ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { brand } from '@/lib/brand';
import { errorCode, friendlyError } from '@/lib/errors';
import { fonts, ForceDark, useTheme } from '@/lib/theme';

import { LiveCardWall, WALL_BG } from './LiveCardWall';
import { FadeIn, Float, PressScale } from './Motion';
import { glassShadow, GlassBlur, IconButton, Input, Text, Wordmark } from './ui';

WebBrowser.maybeCompleteAuthSession();

/** Warm up the Android browser so the OAuth sheet opens quickly. */
function useWarmUpBrowser() {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void WebBrowser.warmUpAsync();
    return () => {
      void WebBrowser.coolDownAsync();
    };
  }, []);
}

/**
 * Push signed-in users to the home screen. Used on every screen that can
 * complete a Clerk session (welcome/sign-up/sign-in's social buttons,
 * sign-up/sign-in's own email flow, sso-callback). Fires off
 * `useAuth().isSignedIn` rather than immediately after `setActive()`, so it
 * can't race React flushing that state update — the authoritative signal,
 * not a same-tick guess. Each caller may *also* call router.replace('/')
 * right after its own setActive() as a same-tick fast path; that's harmless
 * and this hook is what actually guarantees the navigation happens.
 */
export function useRedirectWhenSignedIn() {
  const { isSignedIn } = useAuth();
  useEffect(() => {
    if (isSignedIn) router.replace('/');
  }, [isSignedIn]);
}

/**
 * Shown when Clerk created the session but holds it on a task (e.g. "choose-organization" when the
 * dashboard requires organization membership). The task name is shown so support can tell which
 * Clerk setting caused it.
 */
export const PENDING_TASK_MESSAGE =
  'Your account is ready, but one more sign-in step is needed that the app can\'t show yet. Please try again in a few minutes or contact support.';

export function pendingTaskMessage(task?: { key?: string } | null) {
  return task?.key ? `${PENDING_TASK_MESSAGE} (step: ${task.key})` : PENDING_TASK_MESSAGE;
}

export function clerkErrorMessage(err: unknown) {
  if (isClerkAPIResponseError(err)) return err.errors[0]?.longMessage ?? err.errors[0]?.message ?? 'Request failed';
  // Lost connections get friendly copy; app error codes get theirs; anything else keeps its own message.
  if (err instanceof Error && /network request failed|failed to fetch|network error/i.test(err.message)) return 'No internet connection. Check your connection and try again.';
  if (err instanceof Error && /timed? ?out/i.test(err.message)) return 'That took too long. Please try again.';
  if (errorCode(err) !== 'unknown') return friendlyError(err);
  return err instanceof Error && err.message ? err.message : friendlyError(err);
}

/** App icon + wordmark + tagline at the top of the welcome and sign-in screens. */
export function AuthHero({ size = 44 }: { size?: number }) {
  return (
    <View style={{ gap: 14 }}>
      <FadeIn from={-16}>
        <Float>
          <Image source={require('../../assets/splash-icon.png')} style={{ width: 84, height: 84 }} contentFit="contain" accessible={false} />
        </Float>
      </FadeIn>
      <FadeIn delay={380}><Wordmark size={size} /></FadeIn>
      <FadeIn delay={500}><Text variant="bodyLarge" muted>{brand.tagline}</Text></FadeIn>
    </View>
  );
}

export function AuthTerms() {
  const { c } = useTheme();
  return (
    <Text variant="caption" faint style={{ textAlign: 'center', marginTop: 28, lineHeight: 18 }}>
      By continuing you agree to the{' '}
      <Text variant="caption" color={c.primary} accessibilityRole="link" onPress={() => router.push('/terms')}>Terms</Text>
      {' '}and{' '}
      <Text variant="caption" color={c.primary} accessibilityRole="link" onPress={() => router.push('/privacy')}>Privacy Policy</Text>
      . You must be 18+ to go live.
    </Text>
  );
}

/**
 * Sign-in / sign-up frame (owner's pick D4 · P1, 20 Nov 2026; Figma "Loading + login + sign up"):
 * live-room cards behind a dark veil, the logo in a glass pill, then one centred glass card with the
 * title, subtitle and form. Always dark, whatever the app look is.
 */
export function AuthShell({ title, subtitle, children, hideBack, top }: {
  title: string; subtitle: string; children: ReactNode; hideBack?: boolean;
  /** Shown between the logo and the form card (the login page's big Google / Apple buttons). */
  top?: ReactNode;
}) {
  return (
    <ForceDark.Provider value>
      <View style={{ flex: 1, backgroundColor: WALL_BG }}>
        <StatusBar style="light" />
        <LiveCardWall />
        <SafeAreaView style={{ flex: 1 }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
              <FadeIn from={-12} style={{ alignItems: 'center', marginBottom: 18 }}>
                <View style={[styles.logoPill, AUTH_GLASS]}>
                  <GlassBlur intensity={30} tint="dark" />
                  <LogoTile size={34} />
                  <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 22, lineHeight: 28 }}>{brand.name}</Text>
                </View>
              </FadeIn>
              {top && <FadeIn delay={60}>{top}</FadeIn>}
              <FadeIn delay={120}>
                <View style={[styles.card, AUTH_GLASS]}>
                  <GlassBlur intensity={40} tint="dark" />
                  <Text variant="display" accessibilityRole="header" style={{ textAlign: 'center', fontSize: 28, lineHeight: 34 }}>{title}</Text>
                  <Text variant="bodyLarge" muted style={{ textAlign: 'center', marginTop: 6, marginBottom: 20 }}>{subtitle}</Text>
                  <View style={{ gap: 14 }}>{children}</View>
                </View>
              </FadeIn>
              <AuthTerms />
            </ScrollView>
            {!hideBack && (
              <View style={{ position: 'absolute', top: 8, left: 16 }}>
                <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))} />
              </View>
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </ForceDark.Provider>
  );
}

// Dark glass for the logo pill and the form card; Android has no backdrop blur, so a little more solid.
const AUTH_GLASS = {
  backgroundColor: Platform.OS === 'android' ? 'rgba(15,23,42,0.86)' : 'rgba(15,23,42,0.6)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.16)',
  overflow: 'hidden',
} as const;

/** Small rounded tile with the brand's first letter on the button gradient. */
/** The app logo (the Ring Z mark, assets/logo.png) on the sign-in screens. */
export function LogoTile({ size = 44 }: { size?: number }) {
  return (
    <View style={[{ width: size, height: size, borderRadius: size * 0.24, overflow: 'hidden' }, glassShadow]} accessible={false}>
      <Image source={require('../../assets/logo.png')} style={{ width: size, height: size }} contentFit="cover" />
    </View>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  return <Input autoCapitalize="none" {...props} />;
}

export function FormError({ message }: { message: string | null }) {
  const { c } = useTheme();
  if (!message) return null;
  return <Text color={c.danger} accessibilityRole="alert" accessibilityLiveRegion="polite">{message}</Text>;
}

/** Remembers how this device last signed in, for the "Last used" tag on Welcome. */
export type AuthMethod = 'oauth_google' | 'oauth_apple' | 'email' | 'phone';
const LAST_METHOD_KEY = 'auth.lastMethod';
export async function rememberAuthMethod(m: AuthMethod) {
  try { await AsyncStorage.setItem(LAST_METHOD_KEY, m); } catch { /* storage unavailable: no tag */ }
}
export function useLastAuthMethod() {
  const [m, setM] = useState<AuthMethod | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(LAST_METHOD_KEY).then((v) => setM(v === 'oauth_google' || v === 'oauth_apple' || v === 'email' || v === 'phone' ? v : null)).catch(() => {});
  }, []);
  return m;
}

/** Google / Apple sign-in through Clerk's SSO flow. */
export function useSSOSignIn(onError: (message: string) => void) {
  useWarmUpBrowser();
  useRedirectWhenSignedIn();
  const { startSSOFlow } = useSSO();
  const clerk = useClerk();
  const [pending, setPending] = useState<string | null>(null);

  const start = async (strategy: 'oauth_google' | 'oauth_apple') => {
    setPending(strategy);
    try {
      const { createdSessionId, setActive, authSessionResult, signIn, signUp } = await startSSOFlow({
        strategy,
        redirectUrl: AuthSession.makeRedirectUri({ path: 'sso-callback' }),
      });
      if (createdSessionId) {
        await setActive?.({ session: createdSessionId });
        void rememberAuthMethod(strategy);
        if (clerk.session?.currentTask) return onError(pendingTaskMessage(clerk.session.currentTask));
        // See sign-up.tsx: push home explicitly rather than rely solely on
        // Stack.Protected's guard re-evaluation.
        router.replace('/');
      } else if (signUp?.status === 'missing_requirements') {
        // New account, but the Clerk instance requires fields Google/Apple don't
        // provide (username, phone, password…): collect them in the app.
        void rememberAuthMethod(strategy);
        router.replace('/complete-sign-up');
      } else if (authSessionResult?.type === 'cancel' || authSessionResult?.type === 'dismiss') {
        // User closed the browser sheet before finishing — not an error, just stop quietly.
      } else {
        // The browser session ended but Clerk didn't hand back a session: say why instead of
        // looking like the app "did nothing" (an extra Clerk step, or no result at all).
        const status = signUp?.status ?? signIn?.status;
        onError(
          status
            ? `Sign-in needs an extra step (${status}). Try email sign-in instead.`
            : `Sign-in didn't complete (${authSessionResult?.type ?? 'no response'}). Please try again.`,
        );
      }
    } catch (err) {
      onError(clerkErrorMessage(err));
    } finally {
      setPending(null);
    }
  };
  return { start, pending };
}

/** `divider`: an "or" line below the buttons (default), above them, or none. */
export function SocialButtons({ onError, divider = true }: { onError: (message: string) => void; divider?: boolean | 'above' | 'below' }) {
  const { start, pending } = useSSOSignIn(onError);

  // White Google / Apple buttons side by side (D4 design); Apple isn't offered on Android.
  const buttons = (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <WhitePill label="Google" a11y="Continue with Google" loading={pending === 'oauth_google'} onPress={() => start('oauth_google')}
        icon={<Ionicons name="logo-google" size={18} color="#4285F4" />} />
      {Platform.OS !== 'android' && (
        <WhitePill label="Apple" a11y="Continue with Apple" loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')}
          icon={<Ionicons name="logo-apple" size={19} color="#000000" />} />
      )}
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      {divider === 'above' && <OrDivider label="or" />}
      {buttons}
      {(divider === true || divider === 'below') && <OrDivider />}
    </View>
  );
}

/**
 * The login page's top half (owner, 20 Nov 2026: the reference's sign-in buttons merged above
 * "Welcome back"): a line of text, big Google and Apple pills (Apple on iPhone and web only) with a
 * gold "Last used" tag, then an OR line leading into the email card.
 */
export function SignInPills({ onError }: { onError: (message: string) => void }) {
  const { start, pending } = useSSOSignIn(onError);
  const last = useLastAuthMethod();
  return (
    <View style={{ gap: 14, marginBottom: 18 }}>
      <Text color="#FFFFFF" style={{ textAlign: 'center', fontSize: 17, lineHeight: 24, marginBottom: 4 }}>Sign in to go live, chat and send gifts</Text>
      <BigPill label="Sign in with Google" lastUsed={last === 'oauth_google'} loading={pending === 'oauth_google'} onPress={() => start('oauth_google')}
        icon={<Ionicons name="logo-google" size={22} color="#4285F4" />} />
      {/* Phone is optional: one more way in, never required (owner, 20 Nov 2026). */}
      <BigPill label="Sign in with Phone" teal lastUsed={last === 'phone'} onPress={() => router.push('/phone')}
        icon={<Ionicons name="phone-portrait-outline" size={22} color="#FFFFFF" />} />
      {Platform.OS !== 'android' && (
        <BigPill label="Sign in with Apple" lastUsed={last === 'oauth_apple'} loading={pending === 'oauth_apple'} onPress={() => start('oauth_apple')}
          icon={<Ionicons name="logo-apple" size={24} color="#000000" />} />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6, marginHorizontal: 30 }}>
        <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.35)' }} />
        <Text color="rgba(255,255,255,0.7)">OR</Text>
        <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.35)' }} />
      </View>
    </View>
  );
}

function BigPill({ label, icon, onPress, lastUsed, loading, teal }: { label: string; icon: ReactNode; onPress: () => void; lastUsed?: boolean; loading?: boolean; teal?: boolean }) {
  return (
    <PressScale onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={`${label}${lastUsed ? ', last used' : ''}`}>
      <View style={{ minHeight: 56, borderRadius: 28, backgroundColor: teal ? '#14B8A6' : '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}>
        <View style={{ position: 'absolute', left: 22 }}>{icon}</View>
        {loading ? <ActivityIndicator color={teal ? '#FFFFFF' : '#111827'} /> : <Text style={{ fontSize: 17, fontFamily: fonts.bold }} color={teal ? '#FFFFFF' : '#111827'}>{label}</Text>}
      </View>
      {lastUsed && (
        <View style={{ position: 'absolute', right: 10, top: -12, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: '#FBBF24', borderWidth: 2, borderColor: '#FFFFFF' }}>
          <Text style={{ fontSize: 12, fontFamily: fonts.bold }} color="#3B2600">Last used</Text>
        </View>
      )}
    </PressScale>
  );
}

function WhitePill({ label, a11y, icon, loading, onPress }: { label: string; a11y: string; icon: ReactNode; loading: boolean; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={a11y} style={{ flex: 1 }}>
      <View style={{ minHeight: 52, borderRadius: 26, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {loading ? <ActivityIndicator color="#0F172A" /> : <>{icon}<Text color="#0F172A" style={{ fontFamily: fonts.bold, fontSize: 16 }}>{label}</Text></>}
      </View>
    </PressScale>
  );
}

export function OrDivider({ label = 'or use email' }: { label?: string }) {
  const { c } = useTheme();
  return (
    <View style={styles.dividerRow}>
      <View style={[styles.divider, { backgroundColor: c.divider }]} />
      <Text variant="caption" faint>{label}</Text>
      <View style={[styles.divider, { backgroundColor: c.divider }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16, paddingTop: 56, paddingBottom: 24, maxWidth: 460, width: '100%', alignSelf: 'center' },
  logoPill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 8, paddingRight: 16, paddingVertical: 6, borderRadius: 26 },
  card: { borderRadius: 28, paddingHorizontal: 18, paddingTop: 24, paddingBottom: 20 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  divider: { flex: 1, height: 1 },
});
