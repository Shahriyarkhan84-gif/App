import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, View } from 'react-native';

import { brand } from '@/lib/brand';

import { LiveCardWall, WALL_BG } from './LiveCardWall';
import { FadeIn } from './Motion';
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
  if (done) return <Wordmark size={size} color="#FFFFFF" accent="#5EEAD4" />;
  return (
    <View>
      {/* Invisible copy to measure the full width. */}
      <View style={{ opacity: 0 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}><Wordmark size={size} color="#FFFFFF" accent="#5EEAD4" /></View>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden', width: v.interpolate({ inputRange: [0, 1], outputRange: [0, width || 1] }) }}>
        <View style={{ width: width || undefined }}><Wordmark size={size} color="#FFFFFF" accent="#5EEAD4" /></View>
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
      ];
      loops.forEach((l) => l.start());
    });
    return () => { live = false; loops.forEach((l) => l.stop()); };
  }, [blink]);

  return (
    <View style={{ flex: 1, backgroundColor: WALL_BG, overflow: 'hidden' }}>
      {/* Owner's pick D4 (20 Nov 2026): dimmed live-room cards behind a glowing logo. */}
      <LiveCardWall veil="loading" />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }} accessibilityLabel={`Loading ${brand.name}`} accessibilityRole="progressbar">
        <View style={{ width: 110, height: 110, borderRadius: 26, alignItems: 'center', justifyContent: 'center', shadowColor: '#38BDF8', shadowOpacity: 0.7, shadowRadius: 40, shadowOffset: { width: 0, height: 0 } }}>
          <MascotLogo size={110} v={intro} />
        </View>
        <WrittenWordmark size={36} v={intro.word} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)' }}>
          <Animated.View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E', opacity: blink }} />
          <Text variant="caption" color="#E2E8F0" style={{ fontWeight: '700' }}>Live rooms are on now</Text>
        </View>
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
        ) : (
        <FadeIn delay={1200} from={0}>
          <Text color="rgba(255,255,255,0.9)" style={{ textAlign: 'center', paddingHorizontal: 40, marginTop: 20, textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 }}>Go live, meet people and support the hosts you love.</Text>
        </FadeIn>
        )}
      </View>
    </View>
  );
}
