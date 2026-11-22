import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';

import { useReduceMotion } from './Motion';
import { fonts } from '@/lib/theme';

/**
 * "✋ Join" seat button for party-room viewers (owner, 22 Nov 2026, from their reference): a waving hand,
 * "Join", and two twinkling sparkles. After asking it shows "Asked" (tap again to cancel); once you are on
 * a seat the room shows your mic button (mute / unmute) instead of this.
 */
export function JoinSeatButton({ requested, busy, onPress }: { requested: boolean; busy?: boolean; onPress: () => void }) {
  const reduce = useReduceMotion();
  const [wave] = useState(() => new Animated.Value(0));
  const [twinkle] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduce || requested) return;
    // Hand: two quick waves, then a short rest. Sparkles: slow fade in and out.
    const w = Animated.loop(Animated.sequence([
      Animated.timing(wave, { toValue: 1, duration: 160, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(wave, { toValue: -1, duration: 220, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(wave, { toValue: 1, duration: 220, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(wave, { toValue: 0, duration: 160, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.delay(1100),
    ]));
    const t = Animated.loop(Animated.sequence([
      Animated.timing(twinkle, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(twinkle, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    w.start();
    t.start();
    return () => { w.stop(); t.stop(); wave.setValue(0); };
  }, [reduce, requested, wave, twinkle]);

  const rotate = wave.interpolate({ inputRange: [-1, 1], outputRange: ['-18deg', '18deg'] });
  const sparkA = twinkle.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] });
  const sparkB = twinkle.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] });
  const sparkScale = twinkle.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.15] });

  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={requested ? 'Seat requested. Tap to cancel' : 'Join a seat'} hitSlop={6}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.94 : 1 }], opacity: busy ? 0.6 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: 14, borderRadius: 21,
        backgroundColor: requested ? 'rgba(245,158,11,0.22)' : 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: requested ? '#F59E0B' : 'rgba(255,255,255,0.18)' }}>
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Ionicons name="hand-left" size={20} color={requested ? '#FDE68A' : '#E5E7EB'} />
        </Animated.View>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' }}>{requested ? 'Asked' : 'Join'}</Text>
      </View>
      {!requested && (
        <>
          <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -6, right: -2, opacity: sparkA, transform: [{ scale: sparkScale }] }}>
            <Ionicons name="sparkles" size={13} color="#FDE68A" />
          </Animated.View>
          <Animated.View pointerEvents="none" style={{ position: 'absolute', bottom: -3, left: 20, opacity: sparkB }}>
            <Ionicons name="star" size={6} color="#FFFFFF" />
          </Animated.View>
        </>
      )}
    </Pressable>
  );
}
