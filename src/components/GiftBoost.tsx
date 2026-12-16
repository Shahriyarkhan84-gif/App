import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { Text } from './ui';
import { fonts } from '@/lib/theme';

/**
 * Wraps a live card that just received a gift (owner, 9 Dec 2026: "when a host gets a gift, the card
 * moves up"): it drops into its new first place, pops, and a gold glow and a "🎁 Gift" tag fade out.
 * `at` changes on every new gift, which replays it. Reduce Motion: only the tag shows, briefly.
 */
export function GiftBoost({ at, children }: { at: number; children: ReactNode }) {
  const [v] = useState(() => new Animated.Value(0));
  const [glow] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive) return;
      v.setValue(reduce ? 1 : 0);
      glow.setValue(1);
      if (!reduce) Animated.spring(v, { toValue: 1, friction: 6, tension: 70, useNativeDriver: true }).start();
      Animated.timing(glow, { toValue: 0, duration: 3000, delay: 600, easing: Easing.in(Easing.quad), useNativeDriver: true }).start();
    });
    return () => { alive = false; };
  }, [at, v, glow]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] });
  const scale = v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.9, 1.04, 1] });
  return (
    <Animated.View style={{ transform: [{ translateY }, { scale }] }}>
      {children}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', inset: 0, borderRadius: 14, borderWidth: 3, borderColor: '#FFC24B', opacity: glow,
        shadowColor: '#F59E0B', shadowOpacity: 0.9, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } }} />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 36, left: 8, opacity: glow }}>
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: '#FFC24B' }}>
          <Text color="#2A1A00" style={{ fontFamily: fonts.bold, fontSize: 11 }}>🎁 Gift</Text>
        </View>
      </Animated.View>
    </Animated.View>
  );
}
