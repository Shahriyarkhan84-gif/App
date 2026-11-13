import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Row, Screen, Sheet, Text, type IconName } from '@/components/ui';
import { U } from '@/lib/brand';
import { useAsync, useOffline } from '@/lib/hooks';
import { LEVEL_TIERS, LEVEL_TINT, levelProgress, tierOf, type Level } from '@/lib/levels';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';
import { useMyLevels } from '@/lib/useMyLevels';

type Kind = 'wealth' | 'host';
type Privilege = { from: number; title: string; body: string; badge: 'vip' | 'level'; href?: string; soon?: boolean };

const COPY: Record<Kind, { title: string; points: string; icon: IconName; action: { label: string; href: '/svip' | '/host/live' }; how: string }> = {
  wealth: {
    title: 'Wealth Level', points: 'Wealth Points', icon: 'diamond', action: { label: 'Purchase VIP', href: '/svip' },
    how: `Every ${U.spendOne} you spend on gifts in live rooms and parties adds one wealth point. Levels never go down.`,
  },
  host: {
    title: 'Host Level', points: 'Host Points', icon: 'mic', action: { label: 'Go live', href: '/host/live' },
    how: `Every ${U.spendOne} your viewers send you in gifts adds one host point. Levels never go down.`,
  },
};

// Emblem art per level group (scripts/make-level-emblems.mjs).
const EMBLEMS = {
  wealth: [require('../../assets/levels/wealth-bronze.png'), require('../../assets/levels/wealth-silver.png'), require('../../assets/levels/wealth-gold.png'), require('../../assets/levels/wealth-crystal.png'), require('../../assets/levels/wealth-sapphire.png')],
  host: [require('../../assets/levels/host-bronze.png'), require('../../assets/levels/host-silver.png'), require('../../assets/levels/host-gold.png'), require('../../assets/levels/host-crystal.png'), require('../../assets/levels/host-sapphire.png')],
} as const;

/** Privileges the owner set in platform_settings.level_privileges (empty if not set or unreadable). */
function usePrivileges(kind: Kind) {
  const supabase = useSupabase();
  return useAsync(async () => {
    const r = await supabase.from('platform_settings').select('value').eq('key', 'level_privileges').maybeSingle();
    const list = (r.data?.value as Record<string, unknown> | undefined)?.[kind];
    return Array.isArray(list) ? (list as Privilege[]).filter((p) => p && typeof p.title === 'string') : [];
  }, [kind], `level-privileges:${kind}`);
}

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
  const privileges = usePrivileges(kind).data ?? [];
  const mine = tierOf(level.level);
  const [shown, setShown] = useState(mine);
  const [more, setMore] = useState(false);
  const myTier = LEVEL_TIERS[mine];
  const tier = LEVEL_TIERS[shown];
  const unlocked = level.level >= tier.from;
  const { pct } = levelProgress(level);
  const last = LEVEL_TIERS.length - 1;
  const go = (i: number) => setShown(Math.max(0, Math.min(last, i)));
  const forTier = privileges.filter((p) => (p.from ?? 1) <= tier.to);

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
      {/* You: photo, level badge and name, points and progress, action */}
      <Row gap={12} style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Avatar uri={profile?.avatar_url} name={displayName(profile)} size={56} />
        <View style={{ flex: 1, gap: 6 }}>
          <Row gap={6}>
            <Row gap={3} style={{ paddingLeft: 4, paddingRight: 7, paddingVertical: 2, borderRadius: 10, backgroundColor: `${myTier.color}40`, borderWidth: 1, borderColor: myTier.color }}>
              <Image source={EMBLEMS[kind][mine]} style={{ width: 16, height: 16 }} contentFit="contain" />
              <Text color="#fff" style={{ fontSize: 12, fontWeight: '800' }}>{level.level}</Text>
            </Row>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, fontWeight: '800' }}>{displayName(profile)}</Text>
          </Row>
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }} style={{ height: 5, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
            <View style={{ width: `${Math.round(pct * 100)}%`, height: 5, backgroundColor: '#F2C94C' }} />
          </View>
          <Text variant="caption" color={c.textMuted}>
            {copy.points} {level.amount.toLocaleString()}{level.next != null ? `/${level.next.toLocaleString()}` : ''}
          </Text>
        </View>
        <Pressable onPress={() => router.push(copy.action.href)} accessibilityRole="button"
          style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 22, backgroundColor: '#F3D9B8', alignItems: 'center', maxWidth: 112 }}>
          <Text color="#3B2414" style={{ fontSize: 14, fontWeight: '800', textAlign: 'center' }}>{copy.action.label}</Text>
        </Pressable>
      </Row>

      {/* Emblem of the level group, arrows to move between groups */}
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 40 }}>
        <Pressable onPress={() => go(shown - 1)} disabled={shown === 0} accessibilityRole="button" accessibilityLabel="Previous level group" hitSlop={12} style={{ opacity: shown === 0 ? 0 : 0.6 }}>
          <Ionicons name="chevron-back" size={34} color={c.textMuted} />
        </Pressable>
        <View style={{ width: 190, height: 190, alignItems: 'center', justifyContent: 'center' }}>
          <Image source={EMBLEMS[kind][shown]} style={{ width: 190, height: 190, opacity: unlocked ? 1 : 0.4 }} contentFit="contain" accessibilityLabel={`${tier.name} emblem`} />
          {!unlocked && <Ionicons name="lock-closed" size={36} color="#fff" style={{ position: 'absolute' }} />}
        </View>
        <Pressable onPress={() => go(shown + 1)} disabled={shown === last} accessibilityRole="button" accessibilityLabel="Next level group" hitSlop={12} style={{ opacity: shown === last ? 0 : 0.6 }}>
          <Ionicons name="chevron-forward" size={34} color={c.textMuted} />
        </Pressable>
      </Row>

      <ArcTrack shown={shown} onPick={setShown} unlocked={unlocked} />

      {/* Privileges of the group (owner adds them in platform_settings.level_privileges) */}
      <View style={{ paddingHorizontal: 16, paddingTop: 30, gap: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 19, fontWeight: '800' }}>{unlocked ? 'My Privileges' : 'Privileges'}({forTier.length})</Text>
          {privileges.length > 0 && (
            <Pressable onPress={() => setMore(true)} accessibilityRole="button" hitSlop={8}>
              <Row gap={2}><Text color={c.textMuted} style={{ fontSize: 15 }}>More</Text><Ionicons name="chevron-forward" size={16} color={c.textMuted} /></Row>
            </Pressable>
          )}
        </Row>
        {forTier.map((p) => <PrivilegeCard key={p.title} p={p} kind={kind} tierIndex={shown} />)}
      </View>

      <Sheet visible={more} onClose={() => setMore(false)} title="All privileges">
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
          {privileges.map((p) => (
            <View key={p.title} style={{ gap: 2 }}>
              <Text style={{ fontWeight: '800' }}>{p.title} · from Lv.{p.from ?? 1}</Text>
              <Text color={c.textMuted}>{p.body}</Text>
            </View>
          ))}
        </ScrollView>
      </Sheet>
    </ScrollView>
  );
}

/** A curved track: the shown group in the middle, its neighbours lower on each side. */
function ArcTrack({ shown, onPick, unlocked }: { shown: number; onPick: (i: number) => void; unlocked: boolean }) {
  const { c } = useTheme();
  const R = 520;
  const W = 358;
  const side = 140;
  const drop = R - Math.sqrt(R * R - side * side);
  const points = [-1, 0, 1].map((o) => ({ i: shown + o, o })).filter((p) => p.i >= 0 && p.i < LEVEL_TIERS.length);
  return (
    <View style={{ alignSelf: 'center', width: W, height: 104, marginTop: 28, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', top: 8, left: W / 2 - R, width: R * 2, height: R * 2, borderRadius: R, borderWidth: 2, borderColor: c.border }} />
      {points.map(({ i, o }) => {
        const t = LEVEL_TIERS[i];
        const mid = o === 0;
        const x = W / 2 + o * side;
        const y = 8 + (mid ? 0 : drop);
        return (
          <Pressable key={t.name} onPress={() => onPick(i)} accessibilityRole="button" accessibilityLabel={`${t.name}, levels ${t.from} to ${t.to}`} hitSlop={10}
            style={{ position: 'absolute', left: x - 50, top: y - (mid ? 9 : 4), width: 100, alignItems: 'center' }}>
            <View style={mid
              ? { width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', borderWidth: 3, borderColor: '#5B6470' }
              : { width: 8, height: 8, borderRadius: 4, backgroundColor: c.textMuted }} />
            <Text style={{ marginTop: mid ? 8 : 10, fontSize: mid ? 15 : 12 }} color={mid ? c.text : c.textMuted}>Lv.{t.from}-Lv.{t.to}</Text>
            {mid && <Text style={{ fontSize: 16, marginTop: 2 }} color={unlocked ? '#4FD1C5' : c.textMuted}>{unlocked ? 'Unlocked' : 'Locked'}</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

function PrivilegeCard({ p, kind, tierIndex }: { p: Privilege; kind: Kind; tierIndex: number }) {
  const { c } = useTheme();
  const tier = LEVEL_TIERS[tierIndex];
  const vip = p.badge === 'vip';
  return (
    <Pressable disabled={!p.href} onPress={() => p.href && router.push(p.href as never)} accessibilityRole={p.href ? 'button' : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 18, borderRadius: 16, backgroundColor: c.surface }}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontSize: 17, fontWeight: '800' }}>{p.title}</Text>
        <Text color={c.textMuted} style={{ fontSize: 15 }}>{p.body}</Text>
        {p.soon && <Text variant="caption" color={c.textMuted} style={{ fontStyle: 'italic' }}>Coming soon</Text>}
      </View>
      <Row gap={2} style={{ paddingLeft: 2, paddingRight: 8, paddingVertical: 2, borderRadius: 12, backgroundColor: vip ? '#F3D9B8' : `${tier.color}55` }}>
        <Image source={EMBLEMS[kind][tierIndex]} style={{ width: 22, height: 22 }} contentFit="contain" />
        <Text color={vip ? '#3B2414' : '#fff'} style={{ fontSize: 12, fontWeight: '800', fontStyle: vip ? 'italic' : 'normal' }}>{vip ? 'V' : tier.from}</Text>
      </Row>
    </Pressable>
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
