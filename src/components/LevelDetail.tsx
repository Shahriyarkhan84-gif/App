import { View } from 'react-native';

import { Row, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { levelProgress, type Level } from '@/lib/levels';
import { useTheme } from '@/lib/theme';

export const LEVEL_TINT = { wealth: '#06B6D4', host: '#22C55E' } as const;

/** What a level means and how far it is to the next target. */
export function LevelDetail({ kind, level }: { kind: 'wealth' | 'host'; level: Level }) {
  const { c } = useTheme();
  const tint = LEVEL_TINT[kind];
  const unit = kind === 'host' ? U.earn : U.spend;
  const { pct, toGo } = levelProgress(level);
  return (
    <View style={{ gap: 12 }}>
      <Row gap={10}>
        <Text style={{ fontSize: 34, fontWeight: '800' }} color={tint}>Lv.{level.level}</Text>
        <Text color={c.textMuted}>of {level.max}</Text>
      </Row>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }} style={{ height: 8, borderRadius: 4, backgroundColor: `${tint}33`, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(pct * 100)}%`, height: 8, backgroundColor: tint }} />
      </View>
      <Text color={c.text}>
        {toGo == null ? 'Top level reached.' : `${toGo.toLocaleString()} more ${unit} to Lv.${level.level + 1} (target ${level.next!.toLocaleString()}).`}
      </Text>
      <Text variant="caption" color={c.textMuted}>
        {kind === 'host'
          ? `Grows with the ${U.earn} you receive from gifts while live. So far: ${level.amount.toLocaleString()}.`
          : `Grows with the ${U.spend} you spend on gifts. So far: ${level.amount.toLocaleString()}.`}
      </Text>
    </View>
  );
}
