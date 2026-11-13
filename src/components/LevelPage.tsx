import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Row, Screen, Sheet, Text, type IconName } from '@/components/ui';
import { U } from '@/lib/brand';
import { useOffline } from '@/lib/hooks';
import { LEVEL_TIERS, LEVEL_TINT, levelProgress, tierOf, type Level } from '@/lib/levels';
import { useProfile } from '@/lib/profile';
import { useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';
import { useMyLevels } from '@/lib/useMyLevels';

type Kind = 'wealth' | 'host';
type Privilege = { title: string; body: string; tag: string; href?: '/svip' | '/host/dashboard'; soon?: boolean };

const COPY: Record<Kind, { title: string; points: string; icon: IconName; action: { label: string; href: '/svip' | '/host/live' }; how: string; privileges: Privilege[] }> = {
  wealth: {
    title: 'Wealth Level', points: 'Wealth points', icon: 'diamond', action: { label: 'Get VIP', href: '/svip' },
    how: `Every ${U.spendOne} you spend on gifts in live rooms and parties adds one wealth point. Levels never go down.`,
    privileges: [
      { title: 'VIP', body: 'Get VIP for more perks in live rooms.', tag: 'VIP', href: '/svip' },
      { title: 'Wealth badge', body: 'Your Lv badge next to your name in live rooms.', tag: 'Lv', soon: true },
    ],
  },
  host: {
    title: 'Host Level', points: 'Host points', icon: 'mic', action: { label: 'Go live', href: '/host/live' },
    how: `Every ${U.spendOne} your viewers send you in gifts adds one host point. Levels never go down.`,
    privileges: [
      { title: 'Host badge', body: 'Your Lv badge next to your name when you go live.', tag: 'Lv', soon: true },
      { title: 'Creator Center', body: 'Your earnings, live history and tools.', tag: 'Host', href: '/host/dashboard' },
    ],
  },
};

/**
 * Wealth Level / Host Level page, laid out like the owner's reference (13 Nov) in Zynalive's own art:
 * you (photo, level badge, points and progress, action button), the emblem of a level group with
 * arrows, the group track, Unlocked/Locked, then the group's privileges. "?" explains points and lists
 * every level's target.
 */
export function LevelPage({ kind }: { kind: Kind }) {
  const { c } = useTheme();
  const offline = useOffline();
  const [help, setHelp] = useState(false);
  const { data, error, loading, reload } = useMyLevels();
  const copy = COPY[kind];
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{
        title: copy.title,
        headerRight: () => (
          <Pressable onPress={() => setHelp(true)} accessibilityRole="button" accessibilityLabel="How levels work" hitSlop={10}>
            <Ionicons name="help-circle-outline" size={26} color={c.text} />
          </Pressable>
        ),
      }} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && <LevelBody kind={kind} level={data[kind]} />}
      </StateView>
      <Sheet visible={help && !!data} onClose={() => setHelp(false)} title={`How ${copy.title} works`}>
        {data && <HelpBody kind={kind} level={data[kind]} />}
      </Sheet>
    </Screen>
  );
}

function LevelBody({ kind, level }: { kind: Kind; level: Level }) {
  const { c } = useTheme();
  const { profile } = useProfile();
  const copy = COPY[kind];
  const mine = tierOf(level.level);
  const [shown, setShown] = useState(mine);
  const tier = LEVEL_TIERS[shown];
  const myTier = LEVEL_TIERS[mine];
  const unlocked = level.level >= tier.from;
  const { pct } = levelProgress(level);
  const go = (i: number) => setShown(Math.max(0, Math.min(LEVEL_TIERS.length - 1, i)));

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
      <Row gap={12} style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Avatar uri={profile?.avatar_url} name={displayName(profile)} size={52} />
        <View style={{ flex: 1, gap: 6 }}>
          <Row gap={6}>
            <Row gap={3} style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: myTier.color }}>
              <Ionicons name={copy.icon} size={12} color="#fff" />
              <Text color="#fff" style={{ fontSize: 12, fontWeight: '800' }}>{level.level}</Text>
            </Row>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, fontWeight: '800' }}>{displayName(profile)}</Text>
          </Row>
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }} style={{ height: 5, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
            <View style={{ width: `${Math.round(pct * 100)}%`, height: 5, backgroundColor: '#F2B33D' }} />
          </View>
          <Text variant="caption" color={c.textMuted}>
            {copy.points} {level.amount.toLocaleString()}{level.next != null ? ` / ${level.next.toLocaleString()}` : ' · top level'}
          </Text>
        </View>
        <Pressable onPress={() => router.push(copy.action.href)} accessibilityRole="button"
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: '#F2B33D' }}>
          <Text color="#121417" style={{ fontSize: 13, fontWeight: '800' }}>{copy.action.label}</Text>
        </Pressable>
      </Row>

      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 36, paddingBottom: 28 }}>
        <Pressable onPress={() => go(shown - 1)} disabled={shown === 0} accessibilityRole="button" accessibilityLabel="Previous level group" hitSlop={12} style={{ opacity: shown === 0 ? 0.25 : 1 }}>
          <Ionicons name="chevron-back" size={30} color={c.textMuted} />
        </Pressable>
        <Emblem color={tier.color} deep={tier.deep} icon={copy.icon} dim={!unlocked} />
        <Pressable onPress={() => go(shown + 1)} disabled={shown === LEVEL_TIERS.length - 1} accessibilityRole="button" accessibilityLabel="Next level group" hitSlop={12} style={{ opacity: shown === LEVEL_TIERS.length - 1 ? 0.25 : 1 }}>
          <Ionicons name="chevron-forward" size={30} color={c.textMuted} />
        </Pressable>
      </Row>

      <View style={{ paddingHorizontal: 24 }}>
        <View style={{ height: 18, justifyContent: 'center' }}>
          <View style={{ position: 'absolute', left: 8, right: 8, height: 2, backgroundColor: c.border }} />
          <Row style={{ justifyContent: 'space-between' }}>
            {LEVEL_TIERS.map((t, i) => {
              const on = i === shown;
              return (
                <Pressable key={t.name} onPress={() => setShown(i)} accessibilityRole="button" accessibilityLabel={`${t.name}, levels ${t.from} to ${t.to}`} hitSlop={10}
                  style={{ width: 18, height: 18, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={on
                    ? { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff', borderWidth: 3, borderColor: t.color }
                    : { width: 8, height: 8, borderRadius: 4, backgroundColor: level.level >= t.from ? t.color : c.textMuted }} />
                </Pressable>
              );
            })}
          </Row>
        </View>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          {LEVEL_TIERS.map((t, i) => (
            <Text key={t.name} style={{ fontSize: 10, fontWeight: i === shown ? '800' : '500' }} color={i === shown ? c.text : c.textMuted}>Lv.{t.from}–{t.to}</Text>
          ))}
        </Row>
        <View style={{ alignItems: 'center', gap: 2, paddingTop: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '800' }}>{tier.name} · Lv.{tier.from}–Lv.{tier.to}</Text>
          <Text style={{ fontSize: 14, fontWeight: '800' }} color={unlocked ? '#22C55E' : c.textMuted}>{unlocked ? 'Unlocked' : `Locked · reach Lv.${tier.from}`}</Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: 16, paddingTop: 28, gap: 12 }}>
        <Text style={{ fontSize: 18, fontWeight: '800' }}>{unlocked ? 'My privileges' : 'Privileges'} ({copy.privileges.length})</Text>
        {copy.privileges.map((p) => (
          <Pressable key={p.title} disabled={!p.href} onPress={() => p.href && router.push(p.href)} accessibilityRole={p.href ? 'button' : undefined}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, backgroundColor: c.surface }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 16, fontWeight: '800' }}>{p.title}</Text>
              <Text color={c.textMuted}>{p.body}</Text>
              {p.soon && <Text variant="caption" color={c.textMuted} style={{ fontStyle: 'italic' }}>Coming soon</Text>}
            </View>
            <Row gap={3} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: p.tag === 'VIP' ? '#F2B33D' : tier.color }}>
              <Ionicons name={p.tag === 'VIP' ? 'star' : copy.icon} size={12} color="#fff" />
              <Text color="#fff" style={{ fontSize: 11, fontWeight: '800' }}>{p.tag === 'Lv' ? `Lv ${tier.from}` : p.tag}</Text>
            </Row>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

/** Zynalive's flat level emblem: a rounded diamond in the group's colour with the level icon. */
function Emblem({ color, deep, icon, dim }: { color: string; deep: string; icon: IconName; dim: boolean }) {
  return (
    <View style={{ width: 160, height: 160, alignItems: 'center', justifyContent: 'center', opacity: dim ? 0.45 : 1 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', width: 108, height: 108, borderRadius: 20, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', width: 74, height: 74, borderRadius: 14, backgroundColor: deep, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)', transform: [{ rotate: '45deg' }] }} />
      <Ionicons name={dim ? 'lock-closed' : icon} size={40} color="#fff" />
    </View>
  );
}

function HelpBody({ kind, level }: { kind: Kind; level: Level }) {
  const { c } = useTheme();
  const tint = LEVEL_TINT[kind];
  const targets = level.targets ?? [];
  return (
    <View style={{ gap: 12 }}>
      <Text color={c.text}>{COPY[kind].how}</Text>
      {targets.length > 0 && (
        <View style={{ maxHeight: 360 }}>
          <ScrollView>
            {targets.map((t, i) => (
              <Row key={i} style={{ justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.border }}>
                <Text style={{ fontWeight: '800' }} color={i + 1 === level.level ? tint : c.text}>Lv.{i + 1}{i + 1 === level.level ? ' · you' : ''}</Text>
                <Text color={c.textMuted}>{t.toLocaleString()} points</Text>
              </Row>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
