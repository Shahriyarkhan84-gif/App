import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { Text } from './ui';
import { fonts } from '@/lib/theme';
import { EVENT_ART, NEON_CYAN } from '@/lib/eventArt';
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
      {/* Neon night poster (owner's pick E3): the event's art, darkened on the left for the words. */}
      <View style={{ position: 'absolute', inset: 0, backgroundColor: '#0B0A1F' }} />
      <Image source={EVENT_ART[event?.kind ?? 'gifting']} contentFit="cover" contentPosition="right" accessible={false} style={{ position: 'absolute', inset: 0 }} />
      <LinearGradient colors={['rgba(11,10,31,0.9)', 'rgba(11,10,31,0.45)', 'rgba(11,10,31,0)']} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', inset: 0 }} />
      {phase === 'live' && (
        <View style={{ position: 'absolute', top: 16, left: 20, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 7, backgroundColor: '#E11D48' }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' }} />
          <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5 }}>{t('events.live').toUpperCase()}</Text>
        </View>
      )}
      <View style={{ position: 'absolute', left: 20, top: 56, width: '62%', gap: 6 }}>
        <Text color={NEON_CYAN} style={{ fontFamily: fonts.bold, fontSize: 13, letterSpacing: 1 }}>
          {(event ? t(`events.kind.${event.kind}`) : t('events.title')).toUpperCase()}
        </Text>
        <Text color="#FFFFFF" numberOfLines={3} style={{ fontFamily: fonts.brand, fontSize: 36, lineHeight: 40 }}>{event ? event.title : 'Zynalive Events'}</Text>
        <View style={{ alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(34,211,238,0.6)' }}>
          <Text color={NEON_CYAN} style={{ fontFamily: fonts.bold, fontSize: 13 }}>{when}</Text>
        </View>
      </View>
      {/* The pull hint, Bigo style: neon edge, words and a bobbing arrow. */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center', gap: 2 }}>
        <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 15, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 }}>
          {HINT_TEXT[hint]}
        </Text>
        <Animated.View style={{ transform: [{ translateY: arrowY }, { rotate: hint === 'pull' ? '0deg' : '180deg' }] }}>
          <Ionicons name="chevron-down" size={20} color={NEON_CYAN} />
        </Animated.View>
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: NEON_CYAN }} />
    </View>
  );
}
