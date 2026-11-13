import { router, Stack } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { LEVEL_TINT, LevelSection } from '@/components/LevelSection';
import { resolveState, StateView } from '@/components/StateView';
import { Screen, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { useOffline } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { useMyLevels } from '@/lib/useMyLevels';

type Kind = 'wealth' | 'host';
const PAGES: { id: Kind; label: string; href: '/level/wealth' | '/level/host' }[] = [
  { id: 'wealth', label: 'Wealth level', href: '/level/wealth' },
  { id: 'host', label: 'Host level', href: '/level/host' },
];
const HOW: Record<Kind, { title: string; body: string }> = {
  wealth: { title: 'How to grow your Wealth level', body: `Send gifts in live rooms and parties. Every ${U.spendOne} you spend on gifts counts. Levels never go down.` },
  host: { title: 'How to grow your Host level', body: `Go live and receive gifts. Every ${U.spendOne} your viewers send you counts. Levels never go down.` },
};

/** Wealth level page or Host level page (Figma "Wealth level page + Host level page", Level kit, 13 Nov). */
export function LevelPage({ kind }: { kind: Kind }) {
  const { c } = useTheme();
  const offline = useOffline();
  const { data, error, loading, reload } = useMyLevels();
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ headerTitle: () => <HeaderTabs value={kind} /> }} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
            <LevelSection kind={kind} level={data[kind]} />
            <View style={{ padding: 16, borderRadius: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 6 }}>
              <Text style={{ fontSize: 16, fontWeight: '800' }}>{HOW[kind].title}</Text>
              <Text color={c.textMuted}>{HOW[kind].body}</Text>
            </View>
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}

function HeaderTabs({ value }: { value: Kind }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 24 }}>
      {PAGES.map((t) => {
        const on = t.id === value;
        return (
          <Pressable key={t.id} onPress={() => { if (!on) router.replace(t.href); }} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={8}
            style={{ alignItems: 'center', gap: 6, paddingTop: 6 }}>
            <Text style={{ fontSize: 17, fontWeight: on ? '800' : '500' }} color={on ? c.text : c.textMuted}>{t.label}</Text>
            <View style={{ width: 28, height: 3, borderRadius: 2, backgroundColor: on ? LEVEL_TINT[t.id] : 'transparent' }} />
          </Pressable>
        );
      })}
    </View>
  );
}
