import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';

import { FRAME_ART } from '@/lib/frameArt';
import { useFrameCatalog, type Frame } from '@/lib/frames';

import { Avatar, type IconName } from './ui';

/**
 * An avatar wearing a profile frame: a gradient ring with a soft glow and, for some frames, a
 * small badge on top. Pass `frame` directly (shop previews) or `frameId` (a profile's
 * active_frame_id, looked up in the cached catalog). No frame → the plain avatar with `ring`.
 */
export function FramedAvatar({ uri, name, size = 40, frame, frameId, ring }: {
  uri?: string | null; name?: string | null; size?: number; frame?: Frame | null; frameId?: string | null; ring?: string;
}) {
  const catalog = useFrameCatalog(!frame && !!frameId);
  const f = frame ?? (frameId ? catalog.data?.find((x) => x.id === frameId) : undefined);
  if (!f) return <Avatar uri={uri} name={name} size={size} ring={ring} />;

  // Picture frame: the artwork sits around the photo and spills outside it (crown above, ribbon
  // below) without changing the avatar's place in the layout.
  const art = f.style.image ? FRAME_ART[f.style.image] : undefined;
  if (art) {
    const w = size / (2 * art.r);
    const h = w * art.aspect;
    return (
      <View style={{ width: size, height: size, flexShrink: 0 }}>
        <Avatar uri={uri} name={name} size={size} />
        <Image testID="frame-art" source={art.src} accessible={false} pointerEvents="none" contentFit="contain"
          style={{ position: 'absolute', width: w, height: h, left: size / 2 - art.cx * w, top: size / 2 - art.cy * h }} />
      </View>
    );
  }

  const band = Math.max(3, Math.round(size / 14));
  const outer = size + band * 2;
  const badge = Math.max(16, Math.round(size / 3.2));
  return (
    <View style={{ width: outer, height: outer, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute', width: outer, height: outer, borderRadius: outer / 2,
        shadowColor: f.style.glow, shadowOpacity: 0.8, shadowRadius: band * 2.5, shadowOffset: { width: 0, height: 0 }, elevation: 6,
        backgroundColor: f.style.glow,
      }} />
      <LinearGradient
        testID="frame-ring"
        colors={f.style.colors.length >= 2 ? (f.style.colors as [string, string, ...string[]]) : [f.style.glow, f.style.glow]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ position: 'absolute', width: outer, height: outer, borderRadius: outer / 2 }}
      />
      <Avatar uri={uri} name={name} size={size} />
      {f.style.icon && (
        <View style={{
          position: 'absolute', top: -badge * 0.35, alignSelf: 'center', width: badge, height: badge, borderRadius: badge / 2,
          alignItems: 'center', justifyContent: 'center', backgroundColor: f.style.colors[0], borderWidth: 2, borderColor: '#fff',
        }}>
          <Ionicons name={f.style.icon as IconName} size={badge * 0.6} color="#fff" />
        </View>
      )}
    </View>
  );
}
