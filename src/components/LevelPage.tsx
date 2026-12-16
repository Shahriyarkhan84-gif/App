import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, View } from 'react-native';

import { LevelBadge } from '@/components/LevelBadge';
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
    title: 'Wealth Level', points: 'Wealth points', icon: 'diamond', action: { label: 'Get VIP', href: '/svip' },
    how: `Every ${U.spendOne} you spend on gifts in live rooms and parties adds one wealth point. Levels never go down.`,
  },
  host: {
    title: 'Host Level', points: 'Host points', icon: 'mic', action: { label: 'Go live', href: '/host/live' },
    how: `Every ${U.spendOne} your viewers send you in gifts adds one host point. Levels never go down.`,
  },
};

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
export function LevelPage({ kind: initial, switchable = false }: { kind: Kind; switchable?: boolean }) {
  const { c } = useTheme();
  const offline = useOffline();
  const [help, setHelp] = useState(false);
  const [kind, setKind] = useState<Kind>(initial);
  const { data, error, loading, reload } = useMyLevels();
  const copy = COPY[kind];
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{
        title: copy.title,
        // From the Me "Level" button: Wealth Level and Host Level as two tabs in the header (owner, 13 Nov).
        ...(switchable ? { headerTitle: () => <KindTabs value={kind} onChange={setKind} /> } : null),
        headerRight: () => (
          <Pressable onPress={() => setHelp(true)} accessibilityRole="button" accessibilityLabel="How levels work" hitSlop={10}>
            <Ionicons name="help-circle-outline" size={26} color={c.text} />
          </Pressable>
        ),
      }} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && <LevelBody key={kind} kind={kind} level={data[kind]} />}
      </StateView>
      <Sheet visible={help && !!data} onClose={() => setHelp(false)} title={`How ${copy.title} works`}>
        {data && <HelpBody kind={kind} level={data[kind]} />}
      </Sheet>
    </Screen>
  );
}

function KindTabs({ value, onChange }: { value: Kind; onChange: (k: Kind) => void }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 20 }}>
      {(['wealth', 'host'] as const).map((k) => {
        const on = k === value;
        return (
          <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={8} style={{ alignItems: 'center', gap: 5, paddingTop: 6 }}>
            <Text style={{ fontSize: 17, fontWeight: on ? '800' : '500' }} color={on ? c.text : c.textMuted}>{COPY[k].title}</Text>
            <View style={{ width: 26, height: 3, borderRadius: 2, backgroundColor: on ? LEVEL_TINT[k] : 'transparent' }} />
          </Pressable>
        );
      })}
    </View>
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
        <Avatar uri={profile?.avatar_url} name={displayName(profile)} size={52} />
        <View style={{ flex: 1, gap: 6 }}>
          <Row gap={6}>
<LevelBadge kind={kind} level={level.level} size="md" />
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
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: '#F2B33D' }}>
          <Text color="#121417" style={{ fontSize: 13, fontWeight: '800' }}>{copy.action.label}</Text>
        </Pressable>
      </Row>

      {/* Emblem of the level group, arrows to move between groups */}
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 36, paddingBottom: 20 }}>
        <Pressable onPress={() => go(shown - 1)} disabled={shown === 0} accessibilityRole="button" accessibilityLabel="Previous level group" hitSlop={12} style={{ opacity: shown === 0 ? 0.25 : 1 }}>
          <Ionicons name="chevron-back" size={30} color={c.textMuted} />
        </Pressable>
        <Emblem kind={kind} tierIndex={shown} dim={!unlocked} />
        <Pressable onPress={() => go(shown + 1)} disabled={shown === last} accessibilityRole="button" accessibilityLabel="Next level group" hitSlop={12} style={{ opacity: shown === last ? 0.25 : 1 }}>
          <Ionicons name="chevron-forward" size={30} color={c.textMuted} />
        </Pressable>
      </Row>

      <ArcTrack shown={shown} reached={level.level} onPick={setShown} />
      <View style={{ alignItems: 'center', gap: 2, paddingTop: 14 }}>
        <Text style={{ fontSize: 15, fontWeight: '800' }}>{tier.name} · Lv.{tier.from}–Lv.{tier.to}</Text>
        <Text style={{ fontSize: 14, fontWeight: '800' }} color={unlocked ? '#22C55E' : c.textMuted}>{unlocked ? 'Unlocked' : `Locked · reach Lv.${tier.from}`}</Text>
      </View>

      {/* Privileges of the group (owner adds them in platform_settings.level_privileges) */}
      <View style={{ paddingHorizontal: 16, paddingTop: 28, gap: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 18, fontWeight: '800' }}>{unlocked ? 'My privileges' : 'Privileges'} ({forTier.length})</Text>
          {privileges.length > 0 && (
            <Pressable onPress={() => setMore(true)} accessibilityRole="button" hitSlop={8}>
              <Row gap={2}><Text color={c.textMuted} style={{ fontSize: 14 }}>More</Text><Ionicons name="chevron-forward" size={14} color={c.textMuted} /></Row>
            </Pressable>
          )}
        </Row>
        {forTier.map((p) => <PrivilegeCard key={p.title} p={p} icon={copy.icon} tierIndex={shown} />)}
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

// Multi-colour emblem art per level group (Figma kit "Level/Emblem", rendered by scripts/make-level-emblems.mjs).
const EMBLEMS = {
  wealth: [require('../../assets/levels/wealth-bronze.png'), require('../../assets/levels/wealth-silver.png'), require('../../assets/levels/wealth-gold.png'), require('../../assets/levels/wealth-crystal.png'), require('../../assets/levels/wealth-sapphire.png')],
  host: [require('../../assets/levels/host-bronze.png'), require('../../assets/levels/host-silver.png'), require('../../assets/levels/host-gold.png'), require('../../assets/levels/host-crystal.png'), require('../../assets/levels/host-sapphire.png')],
} as const;

/** The level emblem: a front-view brilliant diamond in 2–3 colours (Wealth) or mic (Host) for the group, no box (owner, 13 Nov). */
function Emblem({ kind, tierIndex, dim }: { kind: Kind; tierIndex: number; dim: boolean }) {
  return (
    <View style={{ width: 200, height: 200, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={EMBLEMS[kind][tierIndex]} style={{ width: 200, height: 200, opacity: dim ? 0.4 : 1 }} contentFit="contain" />
      {dim && <Ionicons name="lock-closed" size={34} color="#fff" style={{ position: 'absolute' }} />}
    </View>
  );
}

/** The level groups along a gentle curve (owner, 13 Nov: "sphere flow", not a straight line). */
function ArcTrack({ shown, reached, onPick }: { shown: number; reached: number; onPick: (i: number) => void }) {
  const { c } = useTheme();
  const W = 342;
  const R = 520;
  const top = 10;
  const pad = 16;
  const n = LEVEL_TIERS.length;
  return (
    <View style={{ alignSelf: 'center', width: W, height: 74, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', top, left: W / 2 - R, width: R * 2, height: R * 2, borderRadius: R, borderWidth: 2, borderColor: c.border }} />
      {LEVEL_TIERS.map((t, i) => {
        const x = pad + (i * (W - pad * 2)) / (n - 1);
        const dx = x - W / 2;
        const y = top + R - Math.sqrt(R * R - dx * dx);
        const on = i === shown;
        const s = on ? 16 : 8;
        return (
          <Pressable key={t.name} onPress={() => onPick(i)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${t.name}, levels ${t.from} to ${t.to}`} hitSlop={8}
            style={{ position: 'absolute', left: Math.max(0, Math.min(W - 64, x - 32)), top: y - s / 2, width: 64, alignItems: i === 0 ? 'flex-start' : i === n - 1 ? 'flex-end' : 'center' }}>
            <View style={[
              on ? { width: s, height: s, borderRadius: s / 2, backgroundColor: '#fff', borderWidth: 3, borderColor: t.color }
                : { width: s, height: s, borderRadius: s / 2, backgroundColor: reached >= t.from ? t.color : c.textMuted },
              i === 0 ? { marginLeft: x - s / 2 } : i === n - 1 ? { marginRight: W - x - s / 2 } : null,
            ]} />
            <Text style={{ marginTop: 4, fontSize: 10, fontWeight: on ? '800' : '500' }} color={on ? c.text : c.textMuted}>Lv.{t.from}–{t.to}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function PrivilegeCard({ p, icon, tierIndex }: { p: Privilege; icon: IconName; tierIndex: number }) {
  const { c } = useTheme();
  const tier = LEVEL_TIERS[tierIndex];
  const vip = p.badge === 'vip';
  return (
    <Pressable disabled={!p.href} onPress={() => p.href && router.push(p.href as never)} accessibilityRole={p.href ? 'button' : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, backgroundColor: c.surface }}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontSize: 16, fontWeight: '800' }}>{p.title}</Text>
        <Text color={c.textMuted}>{p.body}</Text>
        {p.soon && <Text variant="caption" color={c.textMuted} style={{ fontStyle: 'italic' }}>Coming soon</Text>}
      </View>
      <Row gap={3} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: vip ? '#F2B33D' : tier.color }}>
        <Ionicons name={vip ? 'diamond' : icon} size={12} color="#fff" />
        <Text color="#fff" style={{ fontSize: 11, fontWeight: '800' }}>{vip ? 'VIP' : `Lv ${tier.from}`}</Text>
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
