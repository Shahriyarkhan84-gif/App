import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { View } from 'react-native';

import { GiftLottie } from './GiftLottie';
import { GIFT_ANIMATIONS } from '@/lib/giftAnimations';
import { GIFT_IMAGES } from '@/lib/giftImages';

/**
 * A gift's 3D picture (assets/gifts/gNN.webp, key from gift_catalog.image). Gifts without a
 * picture show a plain gift icon, never an emoji (owner, 19 Nov).
 * `animate`: play the gift's Lottie clip instead, when one exists (owner, 19 Dec 2026 — the
 * full-screen burst and combo toasts only; the picker grid stays static so scrolling it doesn't
 * run dozens of animations at once).
 */
export function GiftIcon({ image, size, color = '#FFC24B', animate }: { image?: string | null; size: number; color?: string; animate?: boolean }) {
  const clip = animate && image ? GIFT_ANIMATIONS[image] : undefined;
  if (clip) return <GiftLottie source={clip} size={size} />;
  const src = image ? GIFT_IMAGES[image] : undefined;
  if (src) return <Image source={src} style={{ width: size, height: size }} contentFit="contain" accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="gift" size={Math.round(size * 0.8)} color={color} />
    </View>
  );
}
