import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tapHaptic } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Sheet, Text } from '@/components/ui';
import { Alert, confirmAction } from '@/lib/alert';
import { idempotencyKey, rpc } from '@/lib/api';
import { U, units } from '@/lib/brand';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, ForceDark } from '@/lib/theme';
import { displayName } from '@/lib/types';

/**
 * VIP & SVIP (owner's own page design, 22 Nov 2026: "I want this, don't make it again, remove the old one").
 * The page IS the owner's two pictures (assets/vip/page_vip|svip.webp, with the sample name, photo and
 * numbers cleaned out); the app writes the live photo, name, level, progress, level orbs and totals in
 * the same places. All positions below are in the pictures' own pixels (852 wide).
 * VIP is bought with diamonds (my_vip / buy_vip; prices and days are the owner's, in vip_shop).
 * SVIP is reached by recharging OR by sending diamonds, whichever is further (my_svip).
 * The old monthly VIP membership page is gone.
 */

const ART = {
  vip: require('../../assets/vip/page_vip.webp'),
  svip: require('../../assets/vip/page_svip.webp'),
  orb: require('../../assets/vip/orb.webp'),
  orbOn: require('../../assets/vip/orb_on.webp'),
};
const W0 = 852;
const H0 = 1760;
const GOLD = '#FBBF24';

type Box = { x: number; y: number; w: number; h: number };
type Layout = {
  back: Box; tabVip: Box; tabSvip: Box; help: Box; photo: { cx: number; cy: number; r: number };
  name: Box; pill: Box; member: Box; pct: Box; sent: Box; recharged: Box; bar: Box; need: Box;
  orbs: Box; cta: Box; line1: Box; line2: Box; subVip?: Box; subSvip?: Box;
};
const b = (x0: number, y0: number, x1: number, y1: number): Box => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
const LAYOUT: Record<'vip' | 'svip', Layout> = {
  svip: {
    back: b(35, 4, 112, 84), tabVip: b(212, 9, 422, 79), tabSvip: b(424, 9, 652, 79), help: b(745, 4, 822, 84),
    photo: { cx: 143, cy: 240, r: 90 },
    name: b(28, 344, 292, 398), pill: b(112, 411, 236, 447), member: b(30, 460, 294, 506),
    pct: b(100, 587, 260, 646), sent: b(360, 607, 540, 648), recharged: b(600, 607, 770, 648),
    bar: b(96, 652, 750, 676), need: b(60, 680, 792, 718),
    orbs: b(0, 742, 852, 962), cta: b(128, 1505, 724, 1605), line1: b(150, 1624, 702, 1668), line2: b(150, 1667, 702, 1716),
    subVip: b(163, 973, 419, 1044), subSvip: b(426, 973, 682, 1044),
  },
  vip: {
    back: b(28, 4, 106, 84), tabVip: b(188, 9, 416, 79), tabSvip: b(418, 9, 662, 79), help: b(746, 4, 824, 84),
    photo: { cx: 148, cy: 240, r: 92 },
    name: b(28, 350, 292, 404), pill: b(112, 416, 238, 452), member: b(30, 467, 294, 511),
    pct: b(90, 590, 250, 646), sent: b(365, 609, 545, 648), recharged: b(610, 609, 785, 648),
    bar: b(86, 652, 765, 676), need: b(60, 680, 792, 716),
    orbs: b(0, 748, 852, 976), cta: b(114, 1460, 731, 1562), line1: b(150, 1584, 702, 1628), line2: b(150, 1632, 702, 1681),
  },
};

type Levels = { level: number; sent: number; recharged: number; progress: number; next_at: number | null; levels: number[] };
type Vip = { level: number; expires_at: string | null; daysLeft: number; days: number; prices: (number | null)[]; sent: number; recharged: number };

function short(n: number): string {
  if (n >= 1_000_000_000) return `${+(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${+(n / 1_000).toFixed(1)}K`;
  return String(n);
}
const norm = (x: unknown): Levels | null => {
  if (!x || typeof x !== 'object') return null;
  const v = x as Record<string, unknown>;
  const sent = Number(v.sent ?? 0);
  const recharged = Number(v.recharged ?? 0);
  return { level: Number(v.level ?? 0), sent, recharged, progress: Number(v.progress ?? Math.max(sent, recharged)),
    next_at: v.next_at == null ? null : Number(v.next_at), levels: Array.isArray(v.levels) ? v.levels.map(Number) : [] };
};
const normVip = (x: unknown): Vip | null => {
  if (!x || typeof x !== 'object') return null;
  const v = x as Record<string, unknown>;
  const shop = (v.shop ?? {}) as { days?: number; prices?: unknown[] };
  const expires = (v.expires_at as string | null) ?? null;
  // Worked out when the data loads (not while drawing), so the page stays pure.
  const daysLeft = expires ? Math.max(0, Math.ceil((new Date(expires).getTime() - Date.now()) / 86_400_000)) : 0;
  return { level: Number(v.level ?? 0), expires_at: expires, daysLeft, days: Number(shop.days ?? 30),
    prices: Array.from({ length: 7 }, (_, i) => { const p = shop.prices?.[i]; return p == null ? null : Number(p) || null; }),
    sent: Number(v.sent ?? 0), recharged: Number(v.recharged ?? 0) };
};
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function VipSvipScreen() {
  return (
    <ForceDark.Provider value>
      <VipSvip />
    </ForceDark.Provider>
  );
}

function VipSvip() {
  const supabase = useSupabase();
  const { profile } = useProfile();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'vip' | 'svip'>(params.tab === 'svip' ? 'svip' : 'vip');
  const [help, setHelp] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [vip, svip] = await Promise.all([supabase.rpc('my_vip'), supabase.rpc('my_svip')]);
    if (vip.error && svip.error) throw vip.error;
    return { vip: normVip(vip.data), svip: norm(svip.data) };
  }, [], 'vip-svip');

  const W = Math.min(width, 560);
  const k = W / W0;
  const L = LAYOUT[tab];
  const at = (bx: Box) => ({ position: 'absolute' as const, left: bx.x * k, top: bx.y * k, width: bx.w * k, height: bx.h * k });
  const tag = tab === 'vip' ? 'VIP' : 'SVIP';

  const vip = data?.vip ?? null;
  const sv = data?.svip ?? null;
  const level = (tab === 'vip' ? vip?.level : sv?.level) ?? 0;
  // SVIP: progress toward the next level (recharged or sent, whichever is further).
  const levels = sv?.levels ?? [];
  const amount = sv?.progress ?? 0;
  const prevAt = (sv?.level ?? 0) > 0 ? levels[(sv?.level ?? 1) - 1] ?? 0 : 0;
  const svPct = !sv ? 0 : sv.next_at == null ? 100 : Math.max(0, Math.min(100, Math.floor(((amount - prevAt) / Math.max(1, sv.next_at - prevAt)) * 100)));
  const toNext = sv && sv.next_at != null ? Math.max(0, sv.next_at - amount) : 0;
  // VIP: how much of the bought time is left.
  const daysLeft = vip?.daysLeft ?? 0;
  const vipPct = vip && vip.level > 0 ? Math.max(0, Math.min(100, Math.round((daysLeft / Math.max(1, vip.days)) * 100))) : 0;
  const pct = tab === 'vip' ? vipPct : svPct;
  const sel = pick ?? Math.max(1, Math.min(7, (vip?.level ?? 0) || 1));
  const selPrice = vip?.prices[sel - 1] ?? null;
  const sent = sv?.sent ?? vip?.sent ?? 0;
  const recharged = sv?.recharged ?? vip?.recharged ?? 0;
  const name = profile ? displayName(profile) : '';

  const go = (t: 'vip' | 'svip') => { if (t !== tab) { setTab(t); tapHaptic(); } };
  const buy = () => {
    if (!selPrice) { Alert.alert(`VIP ${sel}`, `VIP ${sel} is not on sale yet.`); return; }
    confirmAction(`Buy VIP ${sel}?`, `${units(selPrice)} · ${vip?.days ?? 30} days.${vip && vip.level === sel ? ' The days are added to the time you have left.' : ''}`, `Pay ${units(selPrice)}`,
      () => void (async () => {
        setBusy(true);
        try {
          // One key per tap: a network retry of this same purchase can never charge twice.
          await rpc(supabase, 'buy_vip', { p_level: sel, p_idempotency_key: idempotencyKey() });
          reload();
        } catch (e) {
          const msg = friendlyError(e);
          if (/enough/i.test(msg)) Alert.alert('Not enough ' + U.spend, msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Recharge', onPress: () => router.push('/wallet') }]);
          else Alert.alert(`VIP ${sel}`, msg);
        } finally {
          setBusy(false);
        }
      })());
  };
  const upgrade = () => (tab === 'vip' ? buy() : router.push('/'));
  const txt = (size: number) => ({ fontSize: size * k, lineHeight: size * k * 1.25, textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 4 });

  return (
    <View style={{ flex: 1, backgroundColor: '#07010F' }}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar style="light" />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom + 16, alignItems: 'center' }}>
          <View style={{ width: W, height: H0 * k }}>
            <Image source={ART[tab]} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} transition={120} />

            {/* Header taps: back, VIP | SVIP, help */}
            <Pressable style={at(L.back)} onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} accessibilityRole="button" accessibilityLabel="Back" />
            <Pressable style={at(L.tabVip)} onPress={() => go('vip')} accessibilityRole="tab" accessibilityState={{ selected: tab === 'vip' }} accessibilityLabel="VIP" />
            <Pressable style={at(L.tabSvip)} onPress={() => go('svip')} accessibilityRole="tab" accessibilityState={{ selected: tab === 'svip' }} accessibilityLabel="SVIP" />
            <Pressable style={at(L.help)} onPress={() => setHelp(true)} accessibilityRole="button" accessibilityLabel="How VIP and SVIP work" />
            {L.subVip && <Pressable style={at(L.subVip)} onPress={() => go('vip')} accessibilityRole="button" accessibilityLabel="VIP benefits" />}
            {L.subSvip && <Pressable style={at(L.subSvip)} onPress={() => go('svip')} accessibilityRole="button" accessibilityLabel="SVIP benefits" />}

            {/* Your photo inside the gold frame, your name, level and member line */}
            <View style={{ position: 'absolute', left: (L.photo.cx - L.photo.r) * k, top: (L.photo.cy - L.photo.r) * k }}>
              <Avatar uri={profile?.avatar_url} name={name} size={L.photo.r * 2 * k} />
            </View>
            <View style={[at(L.name), { alignItems: 'center', justifyContent: 'center' }]}>
              <Text color="#fff" numberOfLines={1} style={[{ fontFamily: fonts.bold }, txt(30)]}>{name}</Text>
            </View>
            <View style={[at(L.pill), { alignItems: 'center', justifyContent: 'center' }]}>
              <Text color={GOLD} numberOfLines={1} style={[{ fontFamily: fonts.brand }, txt(level > 0 ? 28 : 20)]}>{level > 0 ? `${tag} ${level}` : `No ${tag} yet`}</Text>
            </View>
            {level > 0 && (
              <View style={[at(L.member), { flexDirection: 'row', alignItems: 'center', gap: 6 * k }]}>
                <View style={{ width: 28 * k, height: 28 * k, borderRadius: 14 * k, backgroundColor: '#A855F7', alignItems: 'center', justifyContent: 'center' }}>
                  <Text color="#fff" style={[{ fontFamily: fonts.bold }, txt(18)]}>✓</Text>
                </View>
                <Text color="#fff" numberOfLines={1} style={txt(22)}>{`You are ${tag} member`}</Text>
              </View>
            )}

            {/* Progress card */}
            <View style={[at(L.pct), { justifyContent: 'center' }]}>
              <Text color="#fff" style={[{ fontFamily: fonts.brand }, txt(44)]}>{pct}%</Text>
            </View>
            <View style={[at(L.sent), { alignItems: 'center', justifyContent: 'center' }]}>
              <Text color={GOLD} numberOfLines={1} style={[{ fontFamily: fonts.bold }, txt(30)]}>{sent.toLocaleString()}</Text>
            </View>
            <View style={[at(L.recharged), { alignItems: 'center', justifyContent: 'center' }]}>
              <Text color="#fff" numberOfLines={1} style={[{ fontFamily: fonts.bold }, txt(30)]}>{recharged.toLocaleString()}</Text>
            </View>
            <View style={[at(L.bar), { borderRadius: 12 * k, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.5)', overflow: 'hidden', justifyContent: 'center' }]}
              accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
              <LinearGradient colors={['#FDE68A', '#F59E0B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${pct}%`, height: '100%', borderRadius: 12 * k }} />
            </View>
            <View style={[at(L.need), { alignItems: 'center', justifyContent: 'center' }]}>
              <Text color="#fff" numberOfLines={1} style={txt(21)}>
                {tab === 'vip' ? (
                  vip && vip.level > 0 && vip.expires_at
                    ? <>Your <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(21)]}>{`VIP ${vip.level}`}</Text> is active until <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(21)]}>{day(vip.expires_at)}</Text></>
                    : 'Pick a VIP level below and buy it with ' + U.spend
                ) : !sv ? 'SVIP levels are coming soon' : sv.next_at == null ? 'You have reached the top SVIP level' : (
                  <>Recharge or send <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(21)]}>{toNext.toLocaleString()}</Text> more {U.spend} to reach <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(21)]}>{`SVIP ${sv.level + 1}`}</Text></>
                )}
              </Text>
            </View>

            {/* Level orbs */}
            <View style={at(L.orbs)}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 18 * k, gap: 4 * k, minWidth: '100%', justifyContent: 'center' }}>
                {(tab === 'vip' ? (vip?.prices ?? Array(7).fill(null)) : levels).map((th: number | null, i: number) => {
                  const n = i + 1;
                  const on = tab === 'vip' ? n === sel : n === level;
                  const reached = level >= n;
                  const sub = tab === 'vip' ? (th ? short(th) : 'Soon') : short(th ?? 0);
                  const ow = (on ? 156 : 124) * k;
                  const oh = (on ? 177 : 157) * k;
                  return (
                    <Pressable key={n} disabled={tab !== 'vip'} onPress={() => { setPick(n); tapHaptic(); }} accessibilityRole={tab === 'vip' ? 'button' : undefined}
                      accessibilityState={tab === 'vip' ? { selected: on } : undefined}
                      accessibilityLabel={`${tag} ${n}, ${tab === 'vip' ? (th ? units(th) : 'not on sale yet') : short(th ?? 0)}${reached ? ', yours' : ''}`} style={{ alignItems: 'center', width: ow }}>
                      <View style={{ width: ow, height: oh, opacity: on || reached || (tab === 'svip' && n === level + 1) ? 1 : 0.75 }}>
                        <Image source={on ? ART.orbOn : ART.orb} style={StyleSheet.absoluteFill} accessible={false} />
                        <View style={{ position: 'absolute', left: 0, right: 0, top: (on ? 96 : 88) * k, alignItems: 'center' }}>
                          <Text color={on ? GOLD : '#fff'} style={[{ fontFamily: fonts.brand }, txt(on ? 30 : 26)]}>{`${tag}${n}`}</Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 * k, marginTop: 4 * k, paddingHorizontal: 14 * k, paddingVertical: 4 * k, borderRadius: 20 * k,
                        backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.45)' }}>
                        <View style={{ width: 20 * k, height: 20 * k, borderRadius: 10 * k, backgroundColor: GOLD }} />
                        <Text color="#fff" style={[{ fontFamily: fonts.bold }, txt(24)]}>{sub}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Upgrade button (the picture's), and your totals under it */}
            <Pressable style={at(L.cta)} onPress={upgrade} disabled={busy || offline} accessibilityRole="button"
              accessibilityLabel={tab === 'vip' ? (selPrice ? `Buy VIP ${sel} for ${units(selPrice)}` : `VIP ${sel} is not on sale yet`) : 'Upgrade to SVIP: recharge or send gifts'} />
            <View style={[at(L.line1), { alignItems: 'center', justifyContent: 'center' }]}>
              <Text color="#fff" numberOfLines={1} style={txt(22)}>
                {tab === 'vip' ? (
                  <><Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(22)]}>{`VIP ${sel}`}</Text>{selPrice ? ` · ${units(selPrice)} · ${vip?.days ?? 30} days` : ' · not on sale yet'}</>
                ) : (
                  <>Sent <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(22)]}>{sent.toLocaleString()}</Text> · Recharged <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(22)]}>{recharged.toLocaleString()}</Text> {U.Spend}</>
                )}
              </Text>
            </View>
            {(tab === 'vip' ? !!(vip && vip.level > 0) : sv?.next_at != null) && (
              <View style={[at(L.line2), { alignItems: 'center', justifyContent: 'center' }]}>
                <Text color="#fff" numberOfLines={1} style={txt(22)}>
                  {tab === 'vip' ? (
                    <><Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(24)]}>{daysLeft}</Text> days of VIP {vip?.level} left</>
                  ) : (
                    <><Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(24)]}>{toNext.toLocaleString()}</Text> {U.Spend} remaining to reach <Text color={GOLD} style={[{ fontFamily: fonts.bold }, txt(22)]}>{`SVIP${(sv?.level ?? 0) + 1}`}</Text></>
                  )}
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      </StateView>

      <Sheet visible={help} onClose={() => setHelp(false)} title="VIP and SVIP">
        <View style={{ gap: 10 }}>
          <Text><Text style={{ fontFamily: fonts.bold }}>VIP</Text> is bought: pick a level and pay with {U.spend}. It lasts {vip?.days ?? 30} days; buying the same level again adds days.</Text>
          <Text><Text style={{ fontFamily: fonts.bold }}>SVIP</Text> is earned: recharge {U.spend} or send them in gifts, whichever is more counts.{sv?.levels.length ? ` SVIP 1 starts at ${sv.levels[0].toLocaleString()}.` : ''}</Text>
          <Text variant="caption" muted>Refunded purchases and gifts don&apos;t count. Benefits are added level by level; some are still coming.</Text>
        </View>
      </Sheet>
    </View>
  );
}
