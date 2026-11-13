import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Row, Text, type IconName } from '@/components/ui';
import { U } from '@/lib/brand';
import { levelProgress, levelRanges, rangeOf, type Level } from '@/lib/levels';
import { useTheme } from '@/lib/theme';

export const LEVEL_TINT = { wealth: '#06B6D4', host: '#22C55E' } as const;

const COPY = {
  wealth: { title: 'Wealth level', icon: 'diamond' as IconName },
  host: { title: 'Host level', icon: 'mic' as IconName },
};

const fmt = (n: number) => n.toLocaleString();

/**
 * One level section (owner's pick, 13 Nov: options D + F merged): a colour banner with your level,
 * a progress bar, then groups of ten levels; the open group is a ladder from its first level at the
 * top down to its last.
 */
export function LevelSection({ kind, level }: { kind: 'wealth' | 'host'; level: Level }) {
  const { c } = useTheme();
  const tint = LEVEL_TINT[kind];
  const copy = COPY[kind];
  const { pct, toGo } = levelProgress(level);
  const ranges = levelRanges(level.max);
  const [open, setOpen] = useState<number | null>(() => rangeOf(level.level));
  const targets = level.targets ?? [];

  return (
    <View style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
      <Row gap={14} style={{ padding: 16, paddingVertical: 18, backgroundColor: tint }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }}>
          <Ionicons name={copy.icon} size={24} color={tint} />
        </View>
        <View style={{ flex: 1 }}>
          <Text color="#fff" style={{ fontSize: 13, fontWeight: '800', letterSpacing: 0.5 }}>{copy.title.toUpperCase()}</Text>
          <Text color="#fff" style={{ fontSize: 30, fontWeight: '800' }}>Lv.{level.level}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text color="#fff" style={{ fontSize: 11 }}>{toGo == null ? 'top level' : 'to next level'}</Text>
          {toGo != null && <Text color="#fff" style={{ fontSize: 18, fontWeight: '800' }}>{fmt(toGo)}</Text>}
        </View>
      </Row>

      <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 6 }}>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }} style={{ height: 6, borderRadius: 3, backgroundColor: `${tint}33`, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(pct * 100)}%`, height: 6, backgroundColor: tint }} />
        </View>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" color={tint} style={{ fontWeight: '700' }}>{fmt(level.amount)} {U.spend} {kind === 'host' ? 'received' : 'spent'}</Text>
          {level.next != null && <Text variant="caption" color={c.textMuted}>Lv.{level.level + 1} at {fmt(level.next)}</Text>}
        </Row>
      </View>

      {targets.length > 0 && ranges.map((r, gi) => {
        const isOpen = open === gi;
        return (
          <View key={r.from} style={{ borderTopWidth: 1, borderTopColor: c.border }}>
            <Pressable onPress={() => setOpen(isOpen ? null : gi)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
              style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 }}>
              <Text style={{ flex: 1, fontSize: 14, fontWeight: '700' }} color={isOpen ? c.text : c.textMuted}>Level {r.from}–{r.to}</Text>
              <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={c.textMuted} />
            </Pressable>
            {isOpen && (
              <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
                {Array.from({ length: r.to - r.from + 1 }, (_, k) => r.from + k).map((lv) => {
                  const mine = lv === level.level;
                  const got = lv <= level.level;
                  const target = targets[lv - 1] ?? 0;
                  const dot = mine ? 20 : 12;
                  return (
                    <View key={lv} style={{ flexDirection: 'row', gap: 12, alignItems: 'stretch' }}
                      accessible accessibilityLabel={`Level ${lv}, ${fmt(target)} ${U.spend}${mine ? ', your level' : got ? ', reached' : ''}`}>
                      <View style={{ width: 24, alignItems: 'center' }}>
                        <View style={{ width: 3, flex: 1, backgroundColor: lv === r.from ? 'transparent' : got ? tint : c.border }} />
                        <View style={{ width: dot, height: dot, borderRadius: dot / 2, borderWidth: 2, borderColor: got ? tint : c.border, backgroundColor: got ? tint : c.surface }} />
                        <View style={{ width: 3, flex: 1, backgroundColor: lv === r.to ? 'transparent' : lv < level.level ? tint : c.border }} />
                      </View>
                      <Row style={{ flex: 1, marginVertical: 3, paddingHorizontal: 12, paddingVertical: mine ? 12 : 8, borderRadius: 8, borderWidth: 1,
                        borderColor: mine ? tint : c.border, backgroundColor: mine ? `${tint}29` : c.background }}>
                        <Text style={{ flex: 1, fontSize: mine ? 17 : 14, fontWeight: '800' }} color={mine ? tint : got ? c.text : c.textMuted}>Lv {lv}</Text>
                        <Text variant="caption" color={mine ? tint : c.textMuted}>
                          {mine ? 'You are here' : got ? `Reached · ${fmt(target)}` : `${fmt(target)} ${U.spend}`}
                        </Text>
                      </Row>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
