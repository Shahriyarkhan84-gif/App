import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import { onNotice, type Notice } from '@/lib/notice';
import { useTheme } from '@/lib/theme';

/** How long a notice stays: longer messages stay longer (2.5–8 s). */
export function noticeDuration(n: Pick<Notice, 'title' | 'message'>) {
  const chars = n.title.length + (n.message?.length ?? 0);
  return Math.min(8000, 2500 + chars * 40);
}

/**
 * Shows notices (messages that only inform) as a small card at the top that fades away by itself,
 * instead of a pop-up box that has to be closed (owner, 11 Dec 2026). Tap to close early. Mounted
 * once in the root layout; at most two show at a time.
 */
export function NoticeHost() {
  const [items, setItems] = useState<Notice[]>([]);
  const insets = useSafeAreaInsets();
  useEffect(() => onNotice((n) => {
    setItems((list) => [...list.slice(-1), n]);
    AccessibilityInfo.announceForAccessibility([n.title, n.message].filter(Boolean).join('. '));
  }), []);
  if (!items.length) return null;
  const close = (id: number) => setItems((list) => list.filter((x) => x.id !== id));
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, alignItems: 'center', gap: 8, zIndex: 1000 }}>
      {items.map((n) => <NoticeCard key={n.id} notice={n} onDone={() => close(n.id)} />)}
    </View>
  );
}

function NoticeCard({ notice, onDone }: { notice: Notice; onDone: () => void }) {
  const { c } = useTheme();
  const [anim] = useState(() => new Animated.Value(0));
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const t = setTimeout(() => {
      Animated.timing(anim, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => done.current());
    }, noticeDuration(notice));
    return () => clearTimeout(t);
  }, [anim, notice]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] });
  return (
    <Animated.View style={{ opacity: anim, transform: [{ translateY }], width: '100%', maxWidth: 520 }}>
      <Pressable onPress={() => done.current()} accessibilityRole="button" accessibilityLabel={`${notice.title}. Close`}
        style={{ paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.glassEdge,
          shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8, gap: 2 }}>
        <Text variant="label" color={c.text}>{notice.title}</Text>
        {!!notice.message && <Text variant="bodySmall" color={c.textMuted}>{notice.message}</Text>}
      </Pressable>
    </Animated.View>
  );
}
