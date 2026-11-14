import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { useReduceMotion } from '@/components/Motion';
import { Text } from '@/components/ui';

/**
 * Live button, design A (owner, 14 Nov, Figma "Live button · 3 options"): a red LIVE pill with
 * three sound bars that rise and fall in turn and a soft light sweeping across every 2 seconds.
 * Shown on someone's profile while they are live; tapping it opens their live.
 */
export function LivePill({ onPress, viewers }: { onPress: () => void; viewers?: number }) {
  const reduce = useReduceMotion();
  const [bars] = useState(() => [0, 1, 2].map(() => new Animated.Value(0)));
  const [sweep] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(80);

  useEffect(() => {
    if (reduce) return;
    const loops = bars.map((v, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 140),
      Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ])));
    const shine = Animated.loop(Animated.sequence([
      Animated.timing(sweep, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(1100),
      Animated.timing(sweep, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loops.forEach((l) => l.start());
    shine.start();
    return () => { loops.forEach((l) => l.stop()); shine.stop(); };
  }, [bars, sweep, reduce]);

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={viewers != null ? `Live now, ${viewers} watching. Watch` : 'Live now. Watch'} hitSlop={6}
      style={{ shadowColor: '#E11D48', shadowOpacity: 0.55, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 6, borderRadius: 15 }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: 30, borderRadius: 15, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 10, paddingRight: 12 }}>
        <LinearGradient colors={['#FF4D6A', '#E11D48', '#B91C3C']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
        {/* The light that sweeps across. */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 26, transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-30, width + 4] }) }, { skewX: '-20deg' }] }}>
          <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12 }}>
          {bars.map((v, i) => (
            <Animated.View key={i} style={{ width: 3, height: 12, borderRadius: 1.5, backgroundColor: '#FFFFFF',
              // Grows from the bottom: move down by half the height it loses.
              transform: reduce
                ? [{ translateY: [3, 0, 1.8][i] }, { scaleY: [0.5, 1, 0.7][i] }]
                : [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [3.9, 0] }) }, { scaleY: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }] }} />
          ))}
        </View>
        <Text color="#FFFFFF" style={{ fontSize: 13, fontWeight: '800', letterSpacing: 0.3 }}>LIVE</Text>
      </View>
    </Pressable>
  );
}
