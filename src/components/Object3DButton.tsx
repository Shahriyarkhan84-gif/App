import { Image } from 'expo-image';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { fonts } from '@/lib/theme';

/**
 * Floating 3D object buttons (owner's pick G3, 21 Nov 2026: "I want to see this gift button everywhere"):
 * a teal present with a gold ribbon, or a matching teal chat bubble with gold dots, with sparkles and a
 * soft gold glow underneath. Used on the profile, in live and party rooms and in the host's PK dock.
 */
const ART = {
  gift: require('../../assets/ui/gift-present.png'),
  chat: require('../../assets/ui/chat-bubble.png'),
} as const;

export function Object3DButton({ kind, size = 52, label, labelColor = '#FBBF24', onPress, accessibilityLabel, disabled, style }: {
  kind: keyof typeof ART; size?: number; label?: string; labelColor?: string; onPress: () => void; accessibilityLabel: string; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel} hitSlop={6}
      style={({ pressed }) => [{ alignItems: 'center', gap: 4, opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.9 : 1 }] }, style]}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', bottom: size * 0.04, width: size * 0.84, height: size * 0.19, borderRadius: size, backgroundColor: 'rgba(245,158,11,0.35)',
          shadowColor: '#F59E0B', shadowOpacity: 0.9, shadowRadius: size * 0.16, shadowOffset: { width: 0, height: 0 } }} />
        <Image source={ART[kind]} style={{ width: size * 1.04, height: size * 1.04 }} contentFit="contain" accessible={false} />
      </View>
      {label ? <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: labelColor }}>{label}</Text> : null}
    </Pressable>
  );
}
