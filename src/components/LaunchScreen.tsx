import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';

import { brand } from '@/lib/brand';
import { GIFT_IMAGES } from '@/lib/giftImages';

import { Text, Wordmark } from './ui';

type Steps = Record<'pop' | 'wink' | 'word', Animated.Value>;

/** Kitty pops in, gives a little nod, then the name is written out. */
function useIntro(): Steps {
  const [v] = useState<Steps>(() => ({ pop: new Animated.Value(0), wink: new Animated.Value(0), word: new Animated.Value(0) }));
  useEffect(() => {
    let live = true;
    let anim: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live) return;
      if (reduce) {
        Object.values(v).forEach((x) => x.setValue(1));
        return;
      }
      const to = (x: Animated.Value, duration: number, easing: (t: number) => number) =>
        Animated.timing(x, { toValue: 1, duration, easing, useNativeDriver: true });
      anim = Animated.sequence([
        to(v.pop, 520, Easing.out(Easing.back(1.8))),
        Animated.parallel([
          to(v.wink, 600, Easing.inOut(Easing.quad)),
          // Width can't run on the native driver.
          Animated.timing(v.word, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
        ]),
      ]);
      anim.start();
    });
    return () => {
      live = false;
      anim?.stop();
    };
  }, [v]);
  return v;
}

/** The app icon (the Kitty mascot): grows in with a bounce, then tilts its head once. */
function MascotLogo({ size, v }: { size: number; v: Steps }) {
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        opacity: v.pop.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
        transform: [
          { scale: v.pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
          { rotate: v.wink.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: ['0deg', '-8deg', '4deg', '0deg'] }) },
        ],
      }}
    >
      <Image source={require('../../assets/icon.png')} style={{ width: size, height: size, borderRadius: size * 0.24 }} contentFit="cover" />
    </Animated.View>
  );
}

/** "zynalive" revealed left to right, as if being written: a clip that widens over the name, so it works on any background. */
function WrittenWordmark({ size, v }: { size: number; v: Animated.Value }) {
  const [width, setWidth] = useState(0);
  // Once written, show the plain name (no clip), so a late font swap can't cut off the last letter.
  const [done, setDone] = useState(false);
  useEffect(() => {
    const id = v.addListener(({ value }) => { if (value >= 1) setDone(true); });
    return () => v.removeListener(id);
  }, [v]);
  if (done) return <Wordmark size={size} color="#FFFFFF" accent={GOLD} />;
  return (
    <View>
      {/* Invisible copy to measure the full width. */}
      <View style={{ opacity: 0 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}><Wordmark size={size} color="#FFFFFF" accent={GOLD} /></View>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden', width: v.interpolate({ inputRange: [0, 1], outputRange: [0, width || 1] }) }}>
        <View style={{ width: width || undefined }}><Wordmark size={size} color="#FFFFFF" accent={GOLD} /></View>
      </Animated.View>
    </View>
  );
}

/** Branded loading page shown after the native splash while the app starts (Figma "Loading page · B + C"). */
/** Starts the app again (the website reloads; the phone app reloads its bundle). */
function restartApp() {
  if (Platform.OS === 'web') globalThis.location?.reload();
  else void Updates.reloadAsync().catch(() => {});
}

// LP5 layout (Figma "Loading page — 3 more options"), the same as the instant HTML screen in
// scripts/web-landing.mjs: [gift picture, size, left %, top %, tilt°] and [left %, top %, size] sparkles.
const SPLASH_BG = '#0B1E4A';
const GOLD = '#FDE68A';
const GIFTS: [string, number, number, number, number][] = [['g01', 84, 9, 20, -14], ['g12', 100, 64, 18, 12], ['g10', 64, 14, 45, 8], ['g05', 74, 72, 40, -8], ['g03', 84, 8, 64, -10], ['g09', 74, 74, 62, 10], ['g14', 92, 38, 76, 0]];
const SPARKS: [number, number, number][] = [[12, 8, 14], [70, 6, 10], [26, 33, 12], [88, 28, 9], [50, 14, 8], [6, 52, 10], [92, 52, 12], [46, 68, 8], [64, 72, 14], [16, 86, 10], [84, 86, 12], [52, 92, 9]];

/** After this long still loading (sign-in service unreachable, bad internet), offer a way out. */
const SLOW_MS = 12000;

export function LaunchScreen() {
  const intro = useIntro();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, []);
  const [blink] = useState(() => new Animated.Value(1));
  const [float] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let live = true;
    let loops: Animated.CompositeAnimation[] = [];
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      loops = [
        Animated.loop(Animated.sequence([
          Animated.timing(blink, { toValue: 0.2, duration: 600, useNativeDriver: true }),
          Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])),
        // Gifts drift gently up and down.
        Animated.loop(Animated.sequence([
          Animated.timing(float, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(float, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ])),
      ];
      loops.forEach((l) => l.start());
    });
    return () => { live = false; loops.forEach((l) => l.stop()); };
  }, [blink, float]);

  return (
    <View style={{ flex: 1, backgroundColor: SPLASH_BG, overflow: 'hidden' }}>
      {/* Owner's pick LP5 "Gift sparkle" (21 Nov 2026): navy to teal, 3D gifts floating around the logo. */}
      <LinearGradient colors={['#0B1E4A', '#0E4F6B', '#0F766E']} locations={[0, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {SPARKS.map(([x, y, size], i) => (
          <Animated.View key={i} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, opacity: i % 2 ? blink : 0.85 }}>
            <Ionicons name="sparkles" size={size} color={i % 2 ? GOLD : '#FFFFFF'} />
          </Animated.View>
        ))}
        {GIFTS.map(([key, size, x, y, tilt], i) => (
          <Animated.View key={key} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, transform: [{ rotate: `${tilt}deg` }, { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 ? -10 : 10] }) }] }}>
            <Image source={GIFT_IMAGES[key]} style={{ width: size, height: size }} contentFit="contain" />
          </Animated.View>
        ))}
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }} accessibilityLabel={`Loading ${brand.name}`} accessibilityRole="progressbar">
        <View style={{ width: 110, height: 110, borderRadius: 26, alignItems: 'center', justifyContent: 'center', shadowColor: GOLD, shadowOpacity: 0.45, shadowRadius: 40, shadowOffset: { width: 0, height: 0 } }}>
          <MascotLogo size={110} v={intro} />
        </View>
        <WrittenWordmark size={36} v={intro.word} />
        <Text color={GOLD} style={{ fontSize: 15, fontWeight: '700' }}>Unwrapping the fun…</Text>
        {slow ? (
          <View style={{ alignItems: 'center', gap: 12, marginTop: 20, paddingHorizontal: 32 }} accessibilityLiveRegion="polite">
            <Text color="rgba(255,255,255,0.9)" style={{ textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 }}>
              This is taking longer than usual. Check your internet connection, then try again.
            </Text>
            <Pressable onPress={restartApp} accessibilityRole="button" accessibilityLabel="Try again"
              style={{ height: 44, paddingHorizontal: 28, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.92)' }}>
              <Text variant="label" color="#0B1020">Try again</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}
