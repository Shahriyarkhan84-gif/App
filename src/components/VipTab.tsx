import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, ScrollView, View } from 'react-native';

import { FramedAvatar } from './FramedAvatar';
import { tapHaptic, useReduceMotion } from './Motion';
import { Text } from './ui';
import { fonts } from '@/lib/theme';

/**
 * VIP tab (owner's picks, 22 Nov 2026: "T1 benefits and T3 VIP animation"): header with VIP | SVIP,
 * your photo and level next to the VIP crown, a level carousel (the chosen level grows in the middle,
 * neighbours shrink to the sides; swipe or use the arrows), a privilege preview over a row of small
 * benefit icons (tap one to see it), and the gold button.
 * Pictures are cut from the owner's own VIP artwork.
 */
const ART = {
  hero: require('../../assets/vip/hero_vip.webp'),
  orb: require('../../assets/vip/orb.webp'),
  orbOn: require('../../assets/vip/orb_on.webp'),
  crown: require('../../assets/flags/crown.png'),
};
const BENEFITS: { title: string; icon: number; about?: string }[] = [
  { title: 'Premium Badge', icon: require('../../assets/vip/ic_premium_badge.webp'), about: 'A shining VIP badge next to your name' },
  { title: 'Luxury Entrance', icon: require('../../assets/vip/ic_luxury_entrance.webp'), about: 'Arrive in style when you join a room' },
  { title: 'Profile Frames', icon: require('../../assets/vip/ic_profile_frames.webp'), about: 'VIP frames around your profile photo' },
  { title: 'Name Effects', icon: require('../../assets/vip/ic_name_effects.webp'), about: 'Your name glows in chat and on your profile' },
  { title: 'Chat Bubble', icon: require('../../assets/vip/ic_chat_bubble.webp'), about: 'A VIP bubble for your chat messages' },
  { title: 'Exclusive Gifts', icon: require('../../assets/vip/ic_exclusive_gifts.webp'), about: 'Gifts only VIP members can send' },
  { title: 'Lucky ID', icon: require('../../assets/vip/ic_lucky_id.webp'), about: 'An easy-to-remember VIP ID number' },
  { title: 'Party Room Themes', icon: require('../../assets/vip/ic_party_themes.webp'), about: 'Special themes for your party room' },
  { title: 'Priority Support', icon: require('../../assets/vip/ic_priority_support.webp'), about: 'Your questions go to the front of the line' },
  { title: 'VIP Badge', icon: require('../../assets/vip/ic_vip_badge.webp'), about: 'Your VIP level shown everywhere' },
  { title: 'Exclusive Privileges', icon: require('../../assets/vip/ic_exclusive_privileges.webp'), about: 'More VIP perks as you level up' },
];
const GOLD = '#FBBF24';
const PANEL = { backgroundColor: 'rgba(46,16,101,0.6)', borderWidth: 1.5, borderColor: 'rgba(168,85,247,0.6)' } as const;

type Props = {
  width: number; name: string; avatarUrl?: string | null; frameId?: string | null;
  level: number; daysLeft: number; levels: number; sel: number; onSel: (n: number) => void;
  onUpgrade: () => void; onBack: () => void; onSvip: () => void; onHelp: () => void; disabled?: boolean;
};

export function VipTab({ width, name, avatarUrl, frameId, level, daysLeft, levels, sel, onSel, onUpgrade, onBack, onSvip, onHelp, disabled }: Props) {
  const [benIdx, setBenIdx] = useState(0);
  const ben = BENEFITS[benIdx];
  return (
    <View style={{ width, paddingHorizontal: 16, gap: 16 }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
          style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', ...PANEL }}>
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </Pressable>
        <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', padding: 4, borderRadius: 26, ...PANEL }}>
          {(['VIP', 'SVIP'] as const).map((t) => {
            const on = t === 'VIP';
            return (
              <Pressable key={t} onPress={on ? undefined : onSvip} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t}
                style={{ flex: 1, height: 40, borderRadius: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                  backgroundColor: on ? 'rgba(245,158,11,0.18)' : 'transparent', borderWidth: on ? 1.5 : 0, borderColor: GOLD }}>
                <Image source={ART.crown} style={{ width: 20, height: 15 }} accessible={false} />
                <Text color={on ? GOLD : '#fff'} style={{ fontFamily: fonts.brand, fontSize: 18 }}>{t}</Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable onPress={onHelp} accessibilityRole="button" accessibilityLabel="How VIP and SVIP work" hitSlop={8}
          style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', ...PANEL }}>
          <Ionicons name="help" size={22} color="#fff" />
        </Pressable>
      </View>

      {/* You + the VIP crown */}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: '44%', alignItems: 'center', gap: 6 }}>
          <FramedAvatar uri={avatarUrl} name={name} size={92} frameId={frameId} ring={GOLD} />
          <Text color="#fff" numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 16, marginTop: 4 }}>{name}</Text>
          <LinearGradient colors={['#78350F', '#1E0B3A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 16, borderWidth: 1.5, borderColor: GOLD }}>
            <Image source={ART.crown} style={{ width: 18, height: 14 }} accessible={false} />
            <Text color={GOLD} style={{ fontFamily: fonts.brand, fontSize: 15 }}>{level > 0 ? `VIP ${level}` : 'No VIP yet'}</Text>
          </LinearGradient>
          {level > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="checkmark-circle" size={14} color="#A855F7" />
              <Text color="#E9D5FF" style={{ fontSize: 11 }}>You are VIP member</Text>
            </View>
          )}
        </View>
        <Image source={ART.hero} style={{ flex: 1, aspectRatio: 552 / 450 }} contentFit="contain" accessible accessibilityLabel="VIP member crown" />
      </View>

      <LevelCarousel width={width - 32} levels={levels} sel={sel} owned={level} onSel={onSel} />

      {/* Benefits (T1) */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Image source={ART.crown} style={{ width: 24, height: 18 }} accessible={false} />
        <Text accessibilityRole="header" color={GOLD} style={{ fontFamily: fonts.brand, fontSize: 21 }}>VIP Benefits</Text>
        <Image source={ART.crown} style={{ width: 24, height: 18 }} accessible={false} />
      </View>
      {/* Privileges (owner's reference, 22 Nov): a big preview of the chosen benefit, its name and a line,
          over a row of small icons; the chosen icon is gold, the rest dimmed. Swipe the row for more. */}
      <View style={{ alignItems: 'center', gap: 6 }}>
        <LinearGradient colors={['#4C1D95', '#2E1065', '#12021F']}
          style={{ width: '100%', height: 150, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(251,191,36,0.55)' }}>
          <Image key={ben.title} source={ben.icon} style={{ width: 190, height: 106 }} contentFit="contain" transition={180} accessible={false} />
        </LinearGradient>
        <Text accessibilityRole="header" color={GOLD} style={{ fontFamily: fonts.brand, fontSize: 22, marginTop: 6 }}>{`◆  ${ben.title}  ◆`}</Text>
        {ben.about && <Text color="#D8B4FE" style={{ fontSize: 14, textAlign: 'center' }}>{ben.about}</Text>}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: 4, alignItems: 'center' }}>
        {BENEFITS.map((b, i) => {
          const on = i === benIdx;
          return (
            <Pressable key={b.title} onPress={() => { setBenIdx(i); tapHaptic(); }} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={b.title} hitSlop={4}
              style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', opacity: on ? 1 : 0.35,
                backgroundColor: on ? 'rgba(245,158,11,0.18)' : 'transparent', borderWidth: on ? 1.5 : 0, borderColor: GOLD }}>
              <Image source={b.icon} style={{ width: 38, height: 22 }} contentFit="contain" accessible={false} />
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Upgrade */}
      <Pressable onPress={onUpgrade} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Upgrade to VIP ${sel}`}
        style={({ pressed }) => ({ borderRadius: 30, transform: [{ scale: pressed ? 0.98 : 1 }], opacity: disabled ? 0.6 : 1,
          shadowColor: '#F59E0B', shadowOpacity: 0.6, shadowRadius: 18, shadowOffset: { width: 0, height: 4 }, elevation: 8 })}>
        <LinearGradient colors={['#FDE68A', '#F59E0B']} style={{ height: 58, borderRadius: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderWidth: 2, borderColor: '#FEF3C7' }}>
          <Image source={ART.crown} style={{ width: 30, height: 23 }} accessible={false} />
          <Text color="#3B0764" style={{ fontFamily: fonts.brand, fontSize: 19 }}>{`Upgrade to VIP ${sel}`}</Text>
          <Ionicons name="chevron-forward" size={22} color="#3B0764" />
        </LinearGradient>
      </Pressable>
      {level > 0 && <Text color="#E9D5FF" style={{ textAlign: 'center', fontSize: 13 }}>{`${daysLeft} days of VIP ${level} left`}</Text>}
    </View>
  );
}

/**
 * T3 level carousel: all levels sit on a track; the chosen one is big in the middle with a gentle
 * pulse, its neighbours smaller and dimmer at the sides. Swiping or the arrows move one level and the
 * track springs to it. Reduce Motion: no pulse, no spring.
 */
function LevelCarousel({ width, levels, sel, owned, onSel }: { width: number; levels: number; sel: number; owned: number; onSel: (n: number) => void }) {
  const reduce = useReduceMotion();
  const [pos] = useState(() => new Animated.Value(sel - 1));
  const [pulse] = useState(() => new Animated.Value(0));
  const spacing = width * 0.27;
  const go = (n: number) => { const t = Math.max(1, Math.min(levels, n)); if (t !== sel) { onSel(t); tapHaptic(); } };

  useEffect(() => {
    if (reduce) { pos.setValue(sel - 1); return; }
    Animated.spring(pos, { toValue: sel - 1, useNativeDriver: true, friction: 7, tension: 60 }).start();
  }, [sel, reduce, pos]);
  useEffect(() => {
    if (reduce) return;
    const l = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    l.start();
    return () => l.stop();
  }, [reduce, pulse]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderRelease: (_e, g) => { if (g.dx < -40) go(sel + 1); else if (g.dx > 40) go(sel - 1); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [sel, levels]);
  const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  return (
    <View style={{ gap: 10 }}>
      <View {...pan.panHandlers} style={{ height: 150, justifyContent: 'center' }} accessibilityRole="adjustable" accessibilityLabel={`VIP level ${sel} of ${levels}`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => go(e.nativeEvent.actionName === 'increment' ? sel + 1 : sel - 1)}>
        {Array.from({ length: levels }, (_, i) => {
          const range = [i - 2, i - 1, i, i + 1, i + 2];
          const translateX = pos.interpolate({ inputRange: [i - 3, i + 3], outputRange: [3 * spacing, -3 * spacing] });
          const scale = pos.interpolate({ inputRange: range, outputRange: [0.55, 0.78, 1.25, 0.78, 0.55], extrapolate: 'clamp' });
          const opacity = pos.interpolate({ inputRange: range, outputRange: [0, 0.75, 1, 0.75, 0], extrapolate: 'clamp' });
          const on = i === sel - 1;
          return (
            <Animated.View key={i} pointerEvents="box-none"
              style={{ position: 'absolute', left: width / 2 - 45, width: 90, height: 104, alignItems: 'center', zIndex: on ? 2 : 1, opacity, transform: [{ translateX }, { scale }] }}>
              <Pressable onPress={() => go(i + 1)} accessibilityRole="button" accessibilityLabel={`VIP ${i + 1}${owned >= i + 1 ? ', yours' : ''}`}>
                <Animated.View style={{ width: 90, height: 104, transform: [{ scale: on ? glowScale : 1 }] }}>
                  <Image source={on ? ART.orbOn : ART.orb} style={{ width: 90, height: 104 }} contentFit="contain" accessible={false} />
                  <View style={{ position: 'absolute', left: 0, right: 0, top: 54, alignItems: 'center' }}>
                    <Text color={on ? GOLD : '#fff'} style={{ fontFamily: fonts.brand, fontSize: 16, textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 4 }}>{`VIP${i + 1}`}</Text>
                  </View>
                </Animated.View>
              </Pressable>
            </Animated.View>
          );
        })}
        {(['back', 'forward'] as const).map((d) => {
          const can = d === 'back' ? sel > 1 : sel < levels;
          return (
            <Pressable key={d} onPress={() => go(d === 'back' ? sel - 1 : sel + 1)} disabled={!can} accessibilityRole="button" accessibilityLabel={d === 'back' ? 'Previous level' : 'Next level'} hitSlop={8}
              style={{ position: 'absolute', [d === 'back' ? 'left' : 'right']: 0, zIndex: 3, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                backgroundColor: '#2E1065', borderWidth: 1, borderColor: 'rgba(251,191,36,0.6)', opacity: can ? 1 : 0.35 }}>
              <Ionicons name={d === 'back' ? 'chevron-back' : 'chevron-forward'} size={18} color={GOLD} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
        {Array.from({ length: levels }, (_, i) => (
          <View key={i} style={{ width: i === sel - 1 ? 18 : 7, height: 7, borderRadius: 4, backgroundColor: i === sel - 1 ? GOLD : '#6D28D9' }} />
        ))}
      </View>
    </View>
  );
}
