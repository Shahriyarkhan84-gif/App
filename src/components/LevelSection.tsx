import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Row, Text, type IconName } from '@/components/ui';
import { U } from '@/lib/brand';
import { levelProgress, levelRanges, rangeOf, type Level } from '@/lib/levels';
import { useTheme } from '@/lib/theme';

export const LEVEL_TINT = { wealth: '#06B6D4', host: '#22C55E' } as const;

const COPY = {
  wealth: { title: 'Wealth level', icon: 'diamond' as IconName, how: `Grows with the ${U.spend} you spend on gifts.` },
  host: { title: 'Host level', icon: 'mic' as IconName, how: `Grows with the ${U.spend} you receive in gifts while live.` },
};

/** One level section: your level and progress, then every level's target in groups of ten. */
export function LevelSection({ kind, level }: { kind: 'wealth' | 'host'; level: Level }) {
  const { c } = useTheme();
  const tint = LEVEL_TINT[kind];
  const copy = COPY[kind];
  const { pct, toGo } = levelProgress(level);
  const ranges = levelRanges(level.max);
  const [range, setRange] = useState(() => rangeOf(level.level));
  const shown = ranges[Math.min(range, ranges.length - 1)];
  const targets = level.targets ?? [];

  return (
    <View style={{ gap: 14 }}>
      <View style={{ padding: 16, borderRadius: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 12 }}>
        <Row gap={12}>
          <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: tint }}>
            <Ionicons name={copy.icon} size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '800' }}>{copy.title}</Text>
            <Text variant="caption" color={c.textMuted}>{copy.how}</Text>
          </View>
          <Text style={{ fontSize: 26, fontWeight: '800' }} color={tint}>Lv.{level.level}</Text>
        </Row>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }} style={{ height: 8, borderRadius: 4, backgroundColor: `${tint}33`, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(pct * 100)}%`, height: 8, backgroundColor: tint }} />
        </View>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" color={tint} style={{ fontWeight: '700' }}>{level.amount.toLocaleString()} {U.spend}</Text>
          <Text variant="caption" color={c.textMuted}>
            {toGo == null ? 'Top level reached' : `${toGo.toLocaleString()} more to Lv.${level.level + 1}`}
          </Text>
        </Row>
      </View>

      {targets.length > 0 && (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist">
            {ranges.map((r, i) => {
              const on = i === range;
              return (
                <Pressable key={r.from} onPress={() => setRange(i)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: on ? tint : c.surface, borderWidth: 1, borderColor: on ? tint : c.border }}>
                  <Text style={{ fontSize: 13, fontWeight: '700' }} color={on ? '#fff' : c.textMuted}>Level {r.from}–{r.to}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {Array.from({ length: shown.to - shown.from + 1 }, (_, k) => shown.from + k).map((lv) => {
              const mine = lv === level.level;
              const reached = lv <= level.level;
              return (
                <View key={lv} accessibilityLabel={`Level ${lv}, ${(targets[lv - 1] ?? 0).toLocaleString()} ${U.spend}${mine ? ', your level' : ''}`}
                  style={{ width: '48%', flexGrow: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: c.surface, borderWidth: mine ? 2 : 1, borderColor: mine ? tint : c.border }}>
                  <View style={{ alignItems: 'center', paddingVertical: 10 }}>
                    <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 6, backgroundColor: reached ? tint : `${tint}26` }}>
                      <Text style={{ fontSize: 14, fontWeight: '800' }} color={reached ? '#fff' : tint}>Lv {lv}</Text>
                    </View>
                  </View>
                  <View style={{ alignItems: 'center', paddingVertical: 8, backgroundColor: c.background }}>
                    <Text variant="caption" color={c.textMuted}>{(targets[lv - 1] ?? 0).toLocaleString()} {U.spend}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}
