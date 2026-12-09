import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { Text } from './ui';
import { fonts } from '@/lib/theme';
import { eventPhase, timeLeft, type AppEvent } from '@/lib/events';
import { useI18n } from '@/lib/i18n';

/** Height of the hidden "second floor" banner above Home's feed. */
export const SECOND_FLOOR_HEIGHT = 360;

/**
 * Home's "second floor" (owner, 9 Dec 2026, Bigo style): an event banner sits hidden above the feed
 * ("banners for events, not for the host live grid"). Pulling Home down reveals it; past the line the
 * hint turns to "Release to show", and letting go keeps the banner open on screen. Tapping it opens the
 * event (or the events list when there is none); swiping up slides it away. Letting go earlier tucks it
 * away. Shows the event running now, else the next one coming up.
 */
export type FloorHint = 'pull' | 'release' | 'open';
const HINT_TEXT: Record<FloorHint, string> = { pull: 'Pull down to see events', release: 'Release to show', open: 'Tap to open · Swipe up to close' };

export function SecondFloor({ event, hint }: { event: AppEvent | null; hint: FloorHint }) {
  const { t } = useI18n();
  const phase = event ? eventPhase(event) : null;
  const when = !event ? 'Gifting races and PK battle leagues'
    : phase === 'live' ? t('events.endsIn', { time: timeLeft(event.ends_at) }) : t('events.startsIn', { time: timeLeft(event.starts_at) });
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
    <View accessible accessibilityLabel={`${event ? event.title : 'Zynalive Events'}. ${HINT_TEXT[hint]}`}
      style={{ height: SECOND_FLOOR_HEIGHT, overflow: 'hidden', borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
      <LinearGradient colors={['#0C4A6E', '#0369A1', '#0284C7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
      {/* Poster art: soft light rays, gold sparkles and a big glowing trophy. */}
      <View style={{ position: 'absolute', right: -60, top: -40, width: 320, height: 320, borderRadius: 160, backgroundColor: 'rgba(255,194,75,0.18)' }} />
      <View style={{ position: 'absolute', right: -10, top: 10, width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,255,255,0.08)' }} />
      {[[30, 50, 5], [300, 40, 4], [250, 140, 6], [60, 260, 4], [330, 230, 5], [180, 30, 3]].map(([x, y, r], i) => (
        <View key={i} style={{ position: 'absolute', left: x, top: y, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: '#FFE3A3', opacity: 0.8 }} />
      ))}
      <View style={{ position: 'absolute', right: 22, top: 70, width: 140, height: 140, borderRadius: 70, backgroundColor: 'rgba(255,194,75,0.22)' }} />
      <View style={{ position: 'absolute', right: 18, top: 60 }}>
        <Ionicons name={event?.kind === 'pk_battle' ? 'flash' : 'trophy'} size={150} color="#FFC24B" />
      </View>
      {phase === 'live' && (
        <View style={{ position: 'absolute', top: 16, left: 20, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 7, backgroundColor: '#E11D48' }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' }} />
          <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5 }}>{t('events.live').toUpperCase()}</Text>
        </View>
      )}
      <View style={{ position: 'absolute', left: 20, top: 56, width: '62%', gap: 6 }}>
        <Text color="#FFE3A3" style={{ fontFamily: fonts.bold, fontSize: 13, letterSpacing: 1 }}>
          {(event ? t(`events.kind.${event.kind}`) : t('events.title')).toUpperCase()}
        </Text>
        <Text color="#FFFFFF" numberOfLines={3} style={{ fontFamily: fonts.brand, fontSize: 36, lineHeight: 40 }}>{event ? event.title : 'Zynalive Events'}</Text>
        <View style={{ alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.25)', borderWidth: 1, borderColor: 'rgba(255,227,163,0.6)' }}>
          <Text color="#FFE3A3" style={{ fontFamily: fonts.bold, fontSize: 13 }}>{when}</Text>
        </View>
      </View>
      {/* The pull hint, Bigo style: gold edge, words and a bobbing arrow. */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center', gap: 2 }}>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 15, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 }}>
          {HINT_TEXT[hint]}
        </Text>
        <Animated.View style={{ transform: [{ translateY: arrowY }, { rotate: hint === 'pull' ? '0deg' : '180deg' }] }}>
          <Ionicons name="chevron-down" size={20} color="#FFC24B" />
        </Animated.View>
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: '#FFC24B' }} />
    </View>
  );
}
