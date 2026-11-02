import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { liveColors as c } from '@/lib/theme';

import { Row, Sheet, Text } from './ui';

type Icon = ComponentProps<typeof Ionicons>['name'];

export const BEAUTY_ITEMS = [
  { key: 'smooth', label: 'Smooth', icon: 'water-outline' },
  { key: 'brighten', label: 'Brighten', icon: 'sunny-outline' },
  { key: 'tone', label: 'Even tone', icon: 'contrast-outline' },
  { key: 'slim', label: 'Slim face', icon: 'happy-outline' },
  { key: 'eyes', label: 'Eyes', icon: 'eye-outline' },
] as const satisfies readonly { key: string; label: string; icon: Icon }[];
type BeautyKey = (typeof BEAUTY_ITEMS)[number]['key'];

// Each filter's preview: a colour laid over the host's own camera picture, at up to `max` strength.
export const FILTERS = [
  { key: 'original', label: 'Original', colors: ['#475569', '#1E293B'], tint: null, max: 0 },
  { key: 'natural', label: 'Natural', colors: ['#FDE68A', '#F9A8D4'], tint: '#FDE68A', max: 0.12 },
  { key: 'warm', label: 'Warm', colors: ['#F59E0B', '#F43F5E'], tint: '#F59E0B', max: 0.24 },
  { key: 'cool', label: 'Cool', colors: ['#38BDF8', '#6366F1'], tint: '#38BDF8', max: 0.22 },
  { key: 'vivid', label: 'Vivid', colors: ['#22D3EE', '#D946EF'], tint: '#D946EF', max: 0.16 },
  { key: 'rose', label: 'Rose', colors: ['#F9A8D4', '#FB7185'], tint: '#FB7185', max: 0.2 },
  { key: 'film', label: 'Film', colors: ['#A3A3A3', '#78716C'], tint: '#A8A29E', max: 0.26 },
  { key: 'bw', label: 'B&W', colors: ['#E5E7EB', '#111827'], tint: '#111827', max: 0.35 },
] as const;
type FilterKey = (typeof FILTERS)[number]['key'];

const LOOKS: { label: string; values: Partial<Record<BeautyKey, number>> }[] = [
  { label: 'Natural', values: { smooth: 40, brighten: 20, tone: 30, slim: 0, eyes: 0 } },
  { label: 'Soft glam', values: { smooth: 70, brighten: 40, tone: 50, slim: 20, eyes: 15 } },
  { label: 'Clear', values: { smooth: 20, brighten: 10, tone: 20, slim: 0, eyes: 0 } },
];

export type BeautySettings = {
  enabled: boolean;
  selected: BeautyKey;
  values: Record<BeautyKey, number>;
  filter: FilterKey;
  filterStrength: number;
};

const DEFAULTS: BeautySettings = {
  enabled: true,
  selected: 'smooth',
  values: { smooth: 40, brighten: 20, tone: 30, slim: 0, eyes: 0 },
  filter: 'original',
  filterStrength: 70,
};
const KEY = 'live.beauty.v1';

/** The host's beauty and filter choices, remembered on this phone. */
export function useBeauty() {
  const [settings, setSettings] = useState<BeautySettings>(DEFAULTS);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as Partial<BeautySettings>;
        setSettings({ ...DEFAULTS, ...saved, values: { ...DEFAULTS.values, ...saved.values } });
      } catch {
        // A broken saved value falls back to the defaults.
      }
    }).catch(() => {});
  }, []);
  const update = useCallback((patch: Partial<BeautySettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);
  const active = settings.enabled && (settings.filter !== 'original' || Object.values(settings.values).some((v) => v > 0));
  return { settings, update, active };
}

/** Preview of the chosen filter (and brightening) over the host's own picture; never takes touches. */
export function FilterPreview({ settings }: { settings: BeautySettings }) {
  if (!settings.enabled) return null;
  const f = FILTERS.find((x) => x.key === settings.filter);
  const tint = f?.tint ? { color: f.tint, opacity: (f.max * settings.filterStrength) / 100 } : null;
  const bright = (settings.values.brighten / 100) * 0.12;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      {tint && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: tint.color, opacity: tint.opacity }} />}
      {bright > 0 && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF', opacity: bright }} />}
    </View>
  );
}

/** A glass slider (0–100). */
function Slider({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [width, setWidth] = useState(0);
  // Touch handlers on the track itself (its children don't take touches, so locationX is along the track).
  const set = (x: number) => {
    if (width > 0) onChange(Math.round(Math.min(100, Math.max(0, (x / width) * 100))));
  };
  const pct = value / 100;
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="label" color={c.text} style={{ fontSize: 13 }}>{label}</Text>
        <Text variant="label" color={c.primary} style={{ fontSize: 13, fontVariant: ['tabular-nums'] }}>{value}</Text>
      </Row>
      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => set(e.nativeEvent.locationX)}
        onResponderMove={(e) => set(e.nativeEvent.locationX)}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.min(100, Math.max(0, value + (e.nativeEvent.actionName === 'increment' ? 10 : -10))))}
        style={{ height: 28, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)' }} />
        <LinearGradient pointerEvents="none" colors={['#22D3EE', '#A78BFA']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', left: 0, width: width * pct, height: 4, borderRadius: 2 }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, width * pct - 10), width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 3 }} />
      </View>
    </View>
  );
}

/** Beauty panel from the rail: Beauty (smoothing and friends, one-tap looks) and Filters. */
export function BeautySheet({ visible, onClose, beauty }: { visible: boolean; onClose: () => void; beauty: ReturnType<typeof useBeauty> }) {
  const [tab, setTab] = useState<'beauty' | 'filters'>('beauty');
  const { settings: s, update } = beauty;
  const selected = BEAUTY_ITEMS.find((i) => i.key === s.selected) ?? BEAUTY_ITEMS[0];
  const filter = FILTERS.find((f) => f.key === s.filter) ?? FILTERS[0];
  const reset = () => update({ ...DEFAULTS, enabled: true });

  return (
    <Sheet visible={visible} onClose={onClose} tone="live">
      <View style={{ gap: 16 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, gap: 4, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' }}>
            {(['beauty', 'filters'] as const).map((t) => {
              const on = tab === t;
              const label = t === 'beauty' ? 'Beauty' : 'Filters';
              return (
                <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label} style={{ borderRadius: 16, overflow: 'hidden' }}>
                  {on ? (
                    <LinearGradient colors={['#22D3EE', '#818CF8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: 18, paddingVertical: 8 }}>
                      <Text variant="label" color="#06121F" style={{ fontSize: 13 }}>{label}</Text>
                    </LinearGradient>
                  ) : (
                    <Text variant="label" color="#CBD5E1" style={{ fontSize: 13, paddingHorizontal: 18, paddingVertical: 8 }}>{label}</Text>
                  )}
                </Pressable>
              );
            })}
          </View>
          <Pressable onPress={reset} accessibilityRole="button" accessibilityLabel="Reset beauty and filters" hitSlop={8}>
            <Text variant="label" color={c.textMuted} style={{ fontSize: 13 }}>Reset</Text>
          </Pressable>
        </Row>

        {tab === 'beauty' ? (
          <>
            {s.enabled
              ? <Slider label={selected.label} value={s.values[selected.key]} onChange={(v) => update({ values: { ...s.values, [selected.key]: v } })} />
              : <Text variant="caption" color={c.textMuted} style={{ paddingVertical: 12 }}>Beauty is off.</Text>}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              <Item icon="ban-outline" label="Off" on={!s.enabled} onPress={() => update({ enabled: !s.enabled })} />
              {BEAUTY_ITEMS.map((i) => (
                <Item key={i.key} icon={i.icon} label={i.label} on={s.enabled && s.selected === i.key} dot={s.values[i.key] > 0}
                  onPress={() => update({ enabled: true, selected: i.key })} />
              ))}
            </ScrollView>
            <View style={{ gap: 8 }}>
              <Text variant="caption" color={c.textMuted} style={{ fontWeight: '700' }}>One-tap looks</Text>
              <Row gap={8} style={{ flexWrap: 'wrap' }}>
                {LOOKS.map((l) => {
                  const on = s.enabled && BEAUTY_ITEMS.every((i) => (l.values[i.key] ?? 0) === s.values[i.key]);
                  return (
                    <Pressable key={l.label} onPress={() => update({ enabled: true, values: { ...s.values, ...l.values } })} accessibilityRole="button" accessibilityState={{ selected: on }}
                      style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 14, backgroundColor: on ? 'rgba(103,232,249,0.2)' : 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: on ? c.primary : 'rgba(255,255,255,0.12)' }}>
                      <Text variant="label" color={on ? '#A5F3FC' : c.text} style={{ fontSize: 12 }}>{l.label}</Text>
                    </Pressable>
                  );
                })}
              </Row>
            </View>
          </>
        ) : (
          <>
            {filter.key !== 'original'
              ? <Slider label={`${filter.label} · intensity`} value={s.filterStrength} onChange={(v) => update({ filterStrength: v })} />
              : <Text variant="caption" color={c.textMuted} style={{ paddingVertical: 12 }}>Pick a filter.</Text>}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {FILTERS.map((f) => {
                const on = s.filter === f.key;
                return (
                  <Pressable key={f.key} onPress={() => update({ enabled: true, filter: f.key })} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${f.label} filter`} style={{ alignItems: 'center', gap: 6 }}>
                    <LinearGradient colors={f.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                      style={{ width: 62, height: 62, borderRadius: 16, borderWidth: on ? 3 : 1, borderColor: on ? c.primary : 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="person" size={30} color="rgba(255,255,255,0.6)" />
                    </LinearGradient>
                    <Text variant="caption" color={on ? c.primary : '#CBD5E1'} style={{ fontSize: 11 }}>{f.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        )}
        <Text variant="caption" color={c.textFaint}>Preview on your screen. Viewers see beauty and filters after the next app update.</Text>
      </View>
    </Sheet>
  );
}

function Item({ icon, label, on, dot, onPress }: { icon: Icon; label: string; on: boolean; dot?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} style={{ alignItems: 'center', gap: 6, width: 60 }}>
      <View style={{ width: 50, height: 50, borderRadius: 25, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: on ? 2 : 1, borderColor: on ? c.primary : 'rgba(255,255,255,0.14)', backgroundColor: on ? undefined : 'rgba(255,255,255,0.08)' }}>
        {on && <LinearGradient colors={['#22D3EE', '#818CF8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />}
        <Ionicons name={icon} size={22} color={on ? '#06121F' : c.text} />
        {dot && !on && <View style={{ position: 'absolute', top: 6, right: 6, width: 6, height: 6, borderRadius: 3, backgroundColor: c.primary }} />}
      </View>
      <Text variant="caption" color={on ? c.primary : '#CBD5E1'} numberOfLines={1} style={{ fontSize: 11 }}>{label}</Text>
    </Pressable>
  );
}
