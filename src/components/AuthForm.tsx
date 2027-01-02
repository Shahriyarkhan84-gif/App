import { isClerkAPIResponseError, useAuth, useClerk, useSSO } from '@clerk/clerk-expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState, type ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { brand } from '@/lib/brand';
import { errorCode, friendlyError } from '@/lib/errors';
import { Sentry } from '@/lib/sentry';
import { fonts, useTheme } from '@/lib/theme';

import { FadeIn, Float, PressScale } from './Motion';
import { IconButton, Input, Text, Wordmark } from './ui';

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

/**
 * True for Clerk's "no account with that identifier" error. Callers that let someone probe whether
 * an email/phone has an account (password reset, sign-up's "email in use" check) should treat this
 * the same as success instead of surfacing it — same enumeration-safe rule id-sign-in and phone-otp
 * already apply server-side (supabase/functions/id-sign-in, phone-otp): "never says whether an
 * account exists."
 */
export function isUnknownIdentifierError(err: unknown) {
  return isClerkAPIResponseError(err) && err.errors.some((e) => e.code === 'form_identifier_not_found');
}

/** True for Clerk's "session_exists" error: this device's client already has an active session, so
 * `signIn.create()`/`signUp.create()` refuses to start another one. Not a failure — the signed-in
 * user just tried to sign in again (e.g. reopening a stale sign-in screen); callers should treat this
 * the same as a successful sign-in and send them home instead of showing it as an error. */
export function isAlreadySignedInError(err: unknown) {
  return isClerkAPIResponseError(err) && err.errors.some((e) => e.code === 'session_exists');
}

/**
 * Error message for an email/password sign-in attempt (sign-in.tsx, StaffSignIn.tsx): an unknown
 * email and a wrong password get the identical message, same wording id-sign-in uses server-side
 * ("That ID or password is not right.") — so failed sign-ins never reveal whether an account exists.
 */
export function signInErrorMessage(err: unknown) {
  if (isClerkAPIResponseError(err) && err.errors.some((e) => e.code === 'form_identifier_not_found' || e.code === 'form_password_incorrect')) {
    return 'That email or password is not right.';
  }
  return clerkErrorMessage(err);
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
 * Sign-in / sign-up frame (Sunset, Figma B, 16 Dec 2026): a cream page with a soft pink top, a back
 * arrow with the title on the left, a muted subtitle and the form directly on the page (white fields
 * with pink borders). It was live-room cards under a dark veil with a glass card (D4 · P1, 20 Nov).
 */
export function AuthShell({ title, subtitle, children, hideBack, top }: {
  title: string; subtitle: string; children: ReactNode; hideBack?: boolean;
  /** Shown above the form (the login page's big Google / Apple buttons). */
  top?: ReactNode;
}) {
  const { c, scheme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <LinearGradient pointerEvents="none" colors={c.sky} locations={[0, 0.5, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 360 }} />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
            <FadeIn from={-8} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              {!hideBack && (
                <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))} />
              )}
              <Text color={c.text} accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.bold, fontSize: 24, lineHeight: 30 }}>{title}</Text>
            </FadeIn>
            <Text variant="bodyLarge" muted style={{ marginBottom: 18 }}>{subtitle}</Text>
            {top && <FadeIn delay={60} style={{ marginBottom: 14 }}>{top}</FadeIn>}
            <FadeIn delay={120}>
              <View style={{ gap: 14 }}>{children}</View>
            </FadeIn>
            <AuthTerms />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

/** The app logo on sign-in and Welcome: the brand's first letter, white, on the coral button gradient (Figma B). */
export function LogoTile({ size = 44 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} accessible={false}
      style={{ width: size, height: size, borderRadius: size * 0.28, alignItems: 'center', justifyContent: 'center' }}>
      <Text color={c.primaryText} style={{ fontFamily: fonts.brand, fontSize: size * 0.62, lineHeight: size * 0.8 }}>{brand.name.charAt(0)}</Text>
    </LinearGradient>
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
export type AuthMethod = 'oauth_google' | 'oauth_apple' | 'email' | 'phone' | 'id';
const LAST_METHOD_KEY = 'auth.lastMethod';
export async function rememberAuthMethod(m: AuthMethod) {
  try { await AsyncStorage.setItem(LAST_METHOD_KEY, m); } catch { /* storage unavailable: no tag */ }
}
export function useLastAuthMethod() {
  const [m, setM] = useState<AuthMethod | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(LAST_METHOD_KEY).then((v) => setM(v === 'oauth_google' || v === 'oauth_apple' || v === 'email' || v === 'phone' || v === 'id' ? v : null)).catch(() => {});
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
    Sentry.addBreadcrumb({ category: 'auth.sso', message: 'start', data: { strategy } });
    try {
      const { createdSessionId, setActive, authSessionResult, signIn, signUp } = await startSSOFlow({
        strategy,
        redirectUrl: AuthSession.makeRedirectUri({ path: 'sso-callback' }),
      });
      // TEMP diagnostic (2 Jan 2027, Android Google sign-in hang investigation — remove once resolved):
      // never logs a token, code or session id, only booleans/status strings.
      Sentry.addBreadcrumb({
        category: 'auth.sso',
        message: 'startSSOFlow resolved',
        data: {
          strategy,
          hasCreatedSessionId: !!createdSessionId,
          authSessionResultType: authSessionResult?.type ?? null,
          signInStatus: signIn?.status ?? null,
          signUpStatus: signUp?.status ?? null,
        },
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
        // TEMP diagnostic: this is the "Clerk didn't hand back a session" branch — the one a
        // Clerk Dashboard mobile-SSO-redirect-allowlist or Google OAuth client misconfiguration
        // would land in. Reported as a message (not just a breadcrumb) so it shows up as its own
        // searchable Sentry event, with the breadcrumb above attached for the exact shape.
        Sentry.captureMessage('sso_no_session_handback', {
          level: 'warning',
          tags: { strategy },
          extra: { authSessionResultType: authSessionResult?.type ?? null, status: status ?? null },
        });
        onError(
          status
            ? `Sign-in needs an extra step (${status}). Try email sign-in instead.`
            : `Sign-in didn't complete (${authSessionResult?.type ?? 'no response'}). Please try again.`,
        );
      }
    } catch (err) {
      // This device is already signed in (e.g. a stale sign-in screen left open) -- not a failure.
      if (isAlreadySignedInError(err)) {
        void rememberAuthMethod(strategy);
        router.replace('/');
        return;
      }
      // TEMP diagnostic: error shape only (code/message), never the raw error object — Clerk API
      // errors can carry request metadata we don't want verbatim in Sentry.
      Sentry.addBreadcrumb({
        category: 'auth.sso',
        message: 'startSSOFlow threw',
        level: 'error',
        data: { strategy, code: errorCode(err), message: err instanceof Error ? err.message : String(err) },
      });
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

function WhitePill({ label, a11y, icon, loading, onPress }: { label: string; a11y: string; icon: ReactNode; loading: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={a11y} style={{ flex: 1 }}>
      <View style={{ minHeight: 52, borderRadius: 26, backgroundColor: c.violetSurface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {loading ? <ActivityIndicator color={c.text} /> : <>{icon}<Text color={c.text} style={{ fontFamily: fonts.bold, fontSize: 16 }}>{label}</Text></>}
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
  container: { flexGrow: 1, justifyContent: 'flex-start', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24, maxWidth: 460, width: '100%', alignSelf: 'center' },
  logoPill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 8, paddingRight: 16, paddingVertical: 6, borderRadius: 26 },
  card: { borderRadius: 28, paddingHorizontal: 18, paddingTop: 24, paddingBottom: 20 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  divider: { flex: 1, height: 1 },
});
