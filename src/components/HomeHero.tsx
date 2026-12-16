import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { Text } from './ui';
import { eventPhase, timeLeft, type AppEvent } from '@/lib/events';
import { useI18n } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

/** Banner shape: wide and short, like a poster strip under the feed tabs. */
const RATIO = 2.6;
/** Time each slide stays before the banner moves on by itself. */
export const SLIDE_MS = 4500;

/** Next slide index for the auto-advance (wraps to the start). */
export function nextSlide(index: number, count: number) {
  return count > 0 ? (index + 1) % count : 0;
}

/**
 * Home's event banner (owner, 11 Dec 2026, replacing the pull-down "second floor"): a swipeable strip
 * under the feed tabs, one slide per event running now or coming up, with page dots. It moves on by
 * itself every few seconds (not with Reduce Motion) and pauses while touched. Tap opens the event.
 * With no event, one slide opens the events list. Art: E3 neon (src/lib/eventArt.ts).
 */
export function EventCarousel({ events, width }: { events: AppEvent[]; width: number }) {
  const { t } = useI18n();
  const ref = useRef<ScrollView>(null);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const height = Math.round(width / RATIO);
  const slides: (AppEvent | null)[] = events.length ? events : [null];

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);
  useEffect(() => {
    if (slides.length < 2 || held || reduceMotion || width <= 0) return;
    const timer = setTimeout(() => {
      const next = nextSlide(index, slides.length);
      ref.current?.scrollTo({ x: next * width, animated: true });
      setIndex(next);
    }, SLIDE_MS);
    return () => clearTimeout(timer);
  }, [index, held, reduceMotion, slides.length, width]);

  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)));
    setHeld(false);
  };
  if (width <= 0) return null;

  return (
    <View style={{ width, height, borderRadius: 16, overflow: 'hidden', backgroundColor: '#E11D5A' }}>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} snapToInterval={width} decelerationRate="fast"
        onScrollBeginDrag={() => setHeld(true)} onMomentumScrollEnd={onEnd} onScrollEndDrag={(e) => { if (slides.length < 2) onEnd(e); }}
        scrollEventThrottle={32}>
        {slides.map((ev, i) => <Slide key={ev?.id ?? 'all'} event={ev} width={width} height={height} label={`${i + 1} of ${slides.length}`} t={t} />)}
      </ScrollView>
      {slides.length > 1 && (
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 8, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 }}>
          {slides.map((ev, i) => (
            <View key={ev?.id ?? i} style={{ height: 6, width: i === index ? 16 : 6, borderRadius: 3, backgroundColor: i === index ? '#FFFFFF' : 'rgba(255,255,255,0.45)' }} />
          ))}
        </View>
      )}
    </View>
  );
}

function Slide({ event, width, height, label, t }: { event: AppEvent | null; width: number; height: number; label: string; t: ReturnType<typeof useI18n>['t'] }) {
  const { c } = useTheme();
  const phase = event ? eventPhase(event) : null;
  const when = !event ? 'Gifting races and PK battle leagues'
    : phase === 'live' ? t('events.endsIn', { time: timeLeft(event.ends_at) }) : t('events.startsIn', { time: timeLeft(event.starts_at) });
  const title = event ? event.title : 'Zynalive Events';
  return (
    <Pressable onPress={() => router.push(event ? `/events/${event.id}` : '/events')} accessibilityRole="button"
      accessibilityLabel={`${title}. ${when}. Banner ${label}`} style={{ width, height }}>
      <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
      <View style={{ position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' }}>
        <View style={{ width: height * 0.72, height: height * 0.72, borderRadius: height * 0.36, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={event?.kind === 'pk_battle' ? 'flash-outline' : 'trophy-outline'} size={height * 0.38} color="#FFFFFF" accessible={false} />
        </View>
      </View>
      <View style={{ position: 'absolute', left: 16, top: 0, bottom: 0, width: '60%', justifyContent: 'center', gap: 4 }}>
        {phase === 'live' && (
          <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: '#E11D48' }}>
            <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' }} />
            <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.5 }}>{t('events.live').toUpperCase()}</Text>
          </View>
        )}
        <Text color="#FFFFFF" numberOfLines={2} style={{ fontFamily: fonts.brand, fontSize: 22, lineHeight: 26 }}>{title}</Text>
        <Text color="#FFFFFF" numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 13 }}>{when}</Text>
      </View>
    </Pressable>
  );
}
