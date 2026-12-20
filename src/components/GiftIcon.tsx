import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { View } from 'react-native';

import { GiftLottie } from './GiftLottie';
import { GIFT_IMAGES } from '@/lib/giftImages';

/**
 * A gift's 3D picture (assets/gifts/gNN.webp, key from gift_catalog.image). Gifts without a
 * picture show a plain gift icon, never an emoji (owner, 19 Nov).
 * `animationUrl`: play this clip instead of the static picture, when the caller resolved one for
 * this gift (owner, 19–20 Dec 2026 — the full-screen burst and combo toasts only; pass nothing
 * for the picker grid, so scrolling it never runs dozens of clips at once). The caller resolves
 * it (via `useGiftAnimations` in `@/lib/giftAnimations`) rather than this component looking it up
 * itself, so the ~70 static icons in the grid stay hook-free and cheap.
 */
export function GiftIcon({ image, size, color = '#FFC24B', animationUrl }: { image?: string | null; size: number; color?: string; animationUrl?: string }) {
  if (animationUrl) return <GiftLottie source={{ uri: animationUrl }} size={size} />;
  const src = image ? GIFT_IMAGES[image] : undefined;
  if (src) return <Image source={src} style={{ width: size, height: size }} contentFit="contain" accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="gift" size={Math.round(size * 0.8)} color={color} />
    </View>
  );
}
