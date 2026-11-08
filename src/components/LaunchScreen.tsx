import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, View } from 'react-native';

import { brand } from '@/lib/brand';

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
      <Image source={require('../../assets/logo.png')} style={{ width: size, height: size }} contentFit="contain" />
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

// Made-up people (AI pictures from our Figma file, 5 Nov 2026), small JPEGs bundled with the app so the
// loading page never waits on the network. Not real users.
const PHOTOS = [
  require('../../assets/launch/singer.jpg'), require('../../assets/launch/friends.jpg'), require('../../assets/launch/guitar.jpg'),
  require('../../assets/launch/painting.jpg'), require('../../assets/launch/talk.jpg'), require('../../assets/launch/cooking.jpg'),
  require('../../assets/launch/gamer.jpg'), require('../../assets/launch/chai.jpg'),
];
const GLOW_TILES = new Set(['1-2', '2-3']); // two tiles outlined in teal, as if live right now
const BG = '#05070D';
const EDGE_FADE = ['rgba(5,7,13,0.85)', 'rgba(5,7,13,0.35)', 'rgba(5,7,13,0.35)', 'rgba(5,7,13,0.9)'] as const;

/** A wall of live-card photos drifting slowly behind everything (Figma "B + C" with photos). */
function Mosaic({ t }: { t: Animated.Value }) {
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', top: -120, left: -70, right: -70, bottom: -120,
      transform: [{ rotate: '-8deg' }, { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -190] }) }],
    }}>
      {Array.from({ length: 6 }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 10, marginBottom: 10, marginLeft: r % 2 ? 40 : 0 }}>
          {Array.from({ length: 4 }, (__, c) => {
            const glow = GLOW_TILES.has(`${r}-${c}`);
            return (
              <View key={c} style={{
                width: 140, height: 180, borderRadius: 18, overflow: 'hidden', backgroundColor: '#111827',
                borderWidth: glow ? 3 : 0, borderColor: '#2DD4BF', opacity: glow ? 1 : 0.8,
              }}>
                <Image source={PHOTOS[(r * 3 + c) % PHOTOS.length]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" />
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12, margin: 12 }}>
                  {[6, 11, 7].map((h, i) => <View key={i} style={{ width: 3, height: h, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.9)' }} />)}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </Animated.View>
  );
}

/** A glowing ring that spins anticlockwise around the logo while the app loads (cyan → violet → pink), led by its bright tip. */
function SpinRing({ size, t }: { size: number; t: Animated.Value }) {
  const w = 5;
  return (
    <>
      <View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: 'rgba(255,255,255,0.08)' }} />
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', width: size, height: size,
        transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] }) }],
      }}>
        <View style={{
          width: size, height: size, borderRadius: size / 2, borderWidth: w,
          borderTopColor: '#22D3EE', borderRightColor: '#5AA2F0', borderBottomColor: '#2DD4BF', borderLeftColor: 'transparent',
          shadowColor: '#5AA2F0', shadowOpacity: 0.9, shadowRadius: 14, shadowOffset: { width: 0, height: 0 },
        }} />
        {/* Bright tip where the arc starts. */}
        <View style={{ position: 'absolute', top: size * 0.146 - 7 + w / 2, left: size * 0.146 - 7 + w / 2, width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff', shadowColor: '#2DD4BF', shadowOpacity: 1, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }} />
      </Animated.View>
    </>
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
  const [spin] = useState(() => new Animated.Value(0));
  const [drift] = useState(() => new Animated.Value(0));
  const [blink] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let live = true;
    let loops: Animated.CompositeAnimation[] = [];
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      loops = [
        Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true })),
        Animated.loop(Animated.timing(drift, { toValue: 1, duration: 12000, easing: Easing.linear, useNativeDriver: true })),
        Animated.loop(Animated.sequence([
          Animated.timing(blink, { toValue: 0.2, duration: 600, useNativeDriver: true }),
          Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])),
      ];
      loops.forEach((l) => l.start());
    });
    return () => { live = false; loops.forEach((l) => l.stop()); };
  }, [spin, drift, blink]);

  return (
    <View style={{ flex: 1, backgroundColor: BG, overflow: 'hidden' }}>
      <Mosaic t={drift} />
      <LinearGradient pointerEvents="none" colors={EDGE_FADE} locations={[0, 0.3, 0.7, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }} accessibilityLabel={`Loading ${brand.name}`} accessibilityRole="progressbar">
        <View style={{ width: 220, height: 220, alignItems: 'center', justifyContent: 'center' }}>
          <SpinRing size={140} t={spin} />
          <MascotLogo size={80} v={intro} />
        </View>
        <WrittenWordmark size={36} v={intro.word} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 26, paddingHorizontal: 12, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' }}>
          <Animated.View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: '#F43F5E', opacity: blink, shadowColor: '#F43F5E', shadowOpacity: 1, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } }} />
          <Text variant="caption" color="rgba(255,255,255,0.9)" style={{ fontWeight: '800', letterSpacing: 0.6 }}>LIVE</Text>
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
