import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, View } from 'react-native';

import { brand } from '@/lib/brand';

import { Text } from './ui';

/** Starts the app again (the website reloads; the phone app reloads its bundle). */
function restartApp() {
  if (Platform.OS === 'web') globalThis.location?.reload();
  else void Updates.reloadAsync().catch(() => {});
}

// Owner's coral/sunset logo & loading screen pick (18 Dec 2026, Figma "Zynalive — Logo & Loading
// Screen (3 options)", Option A), with the owner's orange Z logo (24 Dec 2026) as a round badge on cream, "ZYNALIVE" and the owner's tagline
// "It's Time To enjoy". The phone splash (assets/splash-icon.png) is the same mark at the same size,
// so the hand-over is seamless. The website shows the same screen in plain HTML at once
// (scripts/web-landing.mjs).
const SPLASH_BG = '#FFF5F1';
const RING = 220;
const CORAL = '#E11D5A';
const INK = '#2A1410';

/** After this long still loading (sign-in service unreachable, bad internet), offer a way out. */
const SLOW_MS = 12000;

/** Loading page shown after the native splash while the app starts (owner's Canva loading screen). */
export function LaunchScreen() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, []);
  // The ring breathes (a soft glow pulse) and "Loading…" fades in and out.
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let live = true;
    let loop: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => { live = false; loop?.stop(); };
  }, [pulse]);

  return (
    <View style={{ flex: 1, backgroundColor: SPLASH_BG, alignItems: 'center', justifyContent: 'center' }}
      accessibilityLabel={`Loading ${brand.name}`} accessibilityRole="progressbar">
      <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ width: RING, height: RING, transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) }],
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }}>
        <Image source={require('../../assets/loading-ring.webp')} style={{ width: RING, height: RING }} contentFit="contain" />
      </Animated.View>
      <Text color={CORAL} style={{ marginTop: 18, fontSize: 22, fontWeight: '500', letterSpacing: 9, paddingLeft: 9 }}>
        {brand.name.toUpperCase()}
      </Text>
      <Text color={INK} style={{ marginTop: 6, fontSize: 14, fontWeight: '500', opacity: 0.75 }}>
        It&apos;s Time To enjoy
      </Text>
      <Animated.Text style={{ marginTop: 14, color: CORAL, fontSize: 13, letterSpacing: 2, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }}>
        Loading...
      </Animated.Text>
      {slow ? (
        <View style={{ alignItems: 'center', gap: 12, marginTop: 28, paddingHorizontal: 32 }} accessibilityLiveRegion="polite">
          <Text color={INK} style={{ textAlign: 'center', opacity: 0.85 }}>
            This is taking longer than usual. Check your internet connection, then try again.
          </Text>
          <Pressable onPress={restartApp} accessibilityRole="button" accessibilityLabel="Try again"
            style={{ height: 44, paddingHorizontal: 28, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: CORAL }}>
            <Text variant="label" color="#FFFFFF">Try again</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
