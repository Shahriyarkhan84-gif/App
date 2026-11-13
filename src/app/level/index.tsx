import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { LEVEL_TINT, LevelSection } from '@/components/LevelSection';
import { resolveState, StateView } from '@/components/StateView';
import { Screen, Text } from '@/components/ui';
import { useOffline } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { useMyLevels } from '@/lib/useMyLevels';

type Kind = 'wealth' | 'host';
const TABS: { id: Kind; label: string }[] = [
  { id: 'wealth', label: 'Wealth level' },
  { id: 'host', label: 'Host level' },
];

/** Level: Wealth level and Host level as two tabs in the header (owner, 13 Nov). */
export default function LevelScreen() {
  const offline = useOffline();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Kind>(params.tab === 'host' ? 'host' : 'wealth');
  const { data, error, loading, reload } = useMyLevels();
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ headerTitle: () => <HeaderTabs value={tab} onChange={setTab} /> }} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            <LevelSection key={tab} kind={tab} level={data[tab]} />
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}

function HeaderTabs({ value, onChange }: { value: Kind; onChange: (k: Kind) => void }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 24 }}>
      {TABS.map((t) => {
        const on = t.id === value;
        return (
          <Pressable key={t.id} onPress={() => onChange(t.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={8}
            style={{ alignItems: 'center', gap: 6, paddingTop: 6 }}>
            <Text style={{ fontSize: 17, fontWeight: on ? '800' : '500' }} color={on ? c.text : c.textMuted}>{t.label}</Text>
            <View style={{ width: 28, height: 3, borderRadius: 2, backgroundColor: on ? LEVEL_TINT[t.id] : 'transparent' }} />
          </Pressable>
        );
      })}
    </View>
  );
}
