import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { Text } from './ui';
import { fonts } from '@/lib/theme';
import { displayName, type Room } from '@/lib/types';

/** Height of the hidden "second floor" banner above Home's feed. */
export const SECOND_FLOOR_HEIGHT = 360;

/**
 * Home's "second floor" (owner, 9 Dec 2026, Bigo style): the big blue "Live Brighter Together" banner
 * sits hidden above the feed. Pulling Home down reveals it; past the line the hint turns to "Release to
 * open", and letting go opens the full banner page (/spotlight). Letting go earlier tucks it away.
 */
export function SecondFloor({ room, ready }: { room: Room | null; ready: boolean }) {
  const photo = room ? room.cover_url ?? room.host?.avatar_url ?? null : null;
  const name = room?.host ? displayName(room.host) : null;
  const [bob] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => loop?.stop();
  }, [bob]);
  const arrowY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, 6] });

  return (
    <View accessible accessibilityLabel={ready ? 'Release to open' : 'Pull down to open Live Brighter Together'}
      style={{ height: SECOND_FLOOR_HEIGHT, overflow: 'hidden', borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
      <LinearGradient colors={['#0C4A6E', '#0369A1', '#0284C7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
      {photo && (
        <>
          <Image source={{ uri: photo }} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '60%' }} contentFit="cover" accessible={false} />
          <LinearGradient colors={['#0369A1', 'rgba(3,105,161,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={{ position: 'absolute', left: '40%', top: 0, bottom: 0, width: '26%' }} />
          <LinearGradient colors={['rgba(12,74,110,0)', 'rgba(12,74,110,0.85)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 120 }} />
        </>
      )}
      {room && (
        <View style={{ position: 'absolute', top: 16, right: 14, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 7, backgroundColor: '#E11D48' }}>
          <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5 }}>LIVE</Text>
        </View>
      )}
      <View style={{ position: 'absolute', left: 20, top: 70, width: '60%' }}>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 40, lineHeight: 42 }}>Live</Text>
        <Text color="#FFC24B" style={{ fontFamily: fonts.brand, fontSize: 40, lineHeight: 42 }}>Brighter</Text>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.brand, fontSize: 40, lineHeight: 42 }}>Together</Text>
        <Text color="rgba(255,255,255,0.9)" style={{ fontSize: 14, marginTop: 8 }} numberOfLines={2}>
          {room && name ? `${name} is live now` : 'Real people. Real fun. Always on.'}
        </Text>
      </View>
      {/* The pull hint, Bigo style: gold edge, words and a bobbing arrow. */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center', gap: 2 }}>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 15, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 }}>
          {ready ? 'Release to open' : 'Pull down to open'}
        </Text>
        <Animated.View style={{ transform: [{ translateY: arrowY }, { rotate: ready ? '180deg' : '0deg' }] }}>
          <Ionicons name="chevron-down" size={20} color="#FFC24B" />
        </Animated.View>
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: '#FFC24B' }} />
    </View>
  );
}
