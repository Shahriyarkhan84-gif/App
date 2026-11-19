import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { View } from 'react-native';

import { GIFT_IMAGES } from '@/lib/giftImages';

/**
 * A gift's 3D picture (assets/gifts/gNN.webp, key from gift_catalog.image). Gifts without a
 * picture show a plain gift icon, never an emoji (owner, 19 Nov).
 */
export function GiftIcon({ image, size, color = '#FFC24B' }: { image?: string | null; size: number; color?: string }) {
  const src = image ? GIFT_IMAGES[image] : undefined;
  if (src) return <Image source={src} style={{ width: size, height: size }} contentFit="contain" accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="gift" size={Math.round(size * 0.8)} color={color} />
    </View>
  );
}
