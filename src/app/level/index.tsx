import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { LEVEL_TINT } from '@/components/LevelDetail';
import { resolveState, StateView } from '@/components/StateView';
import { Row, Screen, Text, type IconName } from '@/components/ui';
import { useOffline } from '@/lib/hooks';
import { levelProgress } from '@/lib/levels';
import { useTheme } from '@/lib/theme';
import { useMyLevels } from '@/lib/useMyLevels';

/** Level: two pages inside, Wealth level and Host level. */
export default function LevelScreen() {
  const { c } = useTheme();
  const offline = useOffline();
  const { data, error, loading, reload } = useMyLevels();
  const pages: { kind: 'wealth' | 'host'; icon: IconName; title: string; href: '/level/wealth' | '/level/host' }[] = [
    { kind: 'wealth', icon: 'diamond', title: 'Wealth level', href: '/level/wealth' },
    { kind: 'host', icon: 'mic', title: 'Host level', href: '/level/host' },
  ];
  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            {pages.map((p) => {
              const lv = data[p.kind];
              const tint = LEVEL_TINT[p.kind];
              const pct = levelProgress(lv).pct;
              return (
                <Pressable key={p.kind} onPress={() => router.push(p.href)} accessibilityRole="button" accessibilityLabel={`${p.title}, level ${lv.level}`}
                  style={{ padding: 16, borderRadius: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 12 }}>
                  <Row gap={12}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: tint }}>
                      <Ionicons name={p.icon} size={22} color="#fff" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 22, fontWeight: '800' }} color={tint}>Lv.{lv.level}</Text>
                      <Text color={c.text}>{p.title}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={c.textMuted} />
                  </Row>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: `${tint}33`, overflow: 'hidden' }}>
                    <View style={{ width: `${Math.round(pct * 100)}%`, height: 6, backgroundColor: tint }} />
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
