import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { BackHandler, View } from 'react-native';

import { PressScale } from './Motion';
import { Text } from './ui';
import { fonts, useTheme } from '@/lib/theme';

/**
 * Step-by-step pages (wallet design W1 "Stepper bar", owner 21 Nov 2026): a 3-part progress bar
 * ("1. Amount · 2. Pay with · 3. Done"), one big question per page and a list of choices.
 */
export function StepBar({ step, labels }: { step: number; labels: readonly string[] }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={`Step ${step + 1} of ${labels.length}: ${labels[step]}`} style={{ flexDirection: 'row', gap: 6 }}>
      {labels.map((l, i) => (
        <View key={l} style={{ flex: 1, gap: 6 }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= step ? c.primary : c.border }} />
          <Text style={{ fontSize: 11, fontFamily: i === step ? fonts.bold : fonts.medium }} color={i === step ? c.text : c.textMuted} numberOfLines={1}>
            {i + 1}. {l}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Big question at the top of a step page. */
export function StepQuestion({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32 }}>{title}</Text>
      {sub ? <Text muted>{sub}</Text> : null}
    </View>
  );
}

/** One choice in a step list: icon, title, subtitle and a radio dot (or something on the right). */
export function ChoiceRow({ icon, title, sub, selected, right, onPress, disabled }: {
  icon?: ReactNode; title: string; sub?: string; selected: boolean; right?: ReactNode; onPress: () => void; disabled?: boolean;
}) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} disabled={disabled} scaleTo={0.98} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} aria-checked={selected}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16,
        backgroundColor: selected ? `${c.primary}14` : c.surface, borderWidth: selected ? 2 : 1, borderColor: selected ? c.primary : c.border, opacity: disabled ? 0.5 : 1 }}>
      {icon}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
        {sub ? <Text variant="caption" muted>{sub}</Text> : null}
      </View>
      {right ?? (
        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: selected ? c.primary : c.textMuted, alignItems: 'center', justifyContent: 'center' }}>
          {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} />}
        </View>
      )}
    </PressScale>
  );
}

/** Round tinted icon for a choice row. */
export function ChoiceIcon({ name, color }: { name: keyof typeof Ionicons.glyphMap; color: string }) {
  return (
    <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}1F` }}>
      <Ionicons name={name} size={21} color={color} />
    </View>
  );
}

/** Android back button goes to the previous step instead of leaving the page. */
export function useStepBack(step: number, back: () => void) {
  useFocusEffect(
    useCallback(() => {
      if (step === 0) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
      return () => sub.remove();
    }, [step, back]),
  );
}

/** Header back arrow that goes to the previous step. */
export function HeaderBack({ onPress }: { onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel="Previous step" hitSlop={12} style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
      <Ionicons name="chevron-back" size={24} color={c.text} />
    </PressScale>
  );
}
