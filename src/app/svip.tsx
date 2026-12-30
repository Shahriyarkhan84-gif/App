import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressScale, tapHaptic } from '@/components/Motion';
import { VipTab } from '@/components/VipTab';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Button, Card, Coin, IconButton, Row, Screen, Segmented, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { idempotencyKey, rpc } from '@/lib/api';
import { U, units } from '@/lib/brand';
import { errorCode, friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, ForceDark, useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';

/**
 * VIP & SVIP (owner's own page design, 22 Nov 2026; SVIP rebuilt on the shared component system,
 * 29 Dec 2026). The VIP tab is drawn by VipTab (owner's picks T1 benefits + T3 level carousel,
 * unchanged); the SVIP tab is built from Screen/Card/Button so it needs no bespoke artwork overlay.
 * Both tabs stay on the dark "glam" palette (ForceDark) that VIP/SVIP has always used — now drawn
 * entirely from theme tokens instead of one-off hex, so it tracks whichever dark preset is live.
 * VIP is bought with diamonds (my_vip / buy_vip; prices and days are the owner's, in vip_shop).
 * SVIP is reached by recharging OR by sending diamonds, whichever is further (my_svip).
 */

// What each VIP level adds (owner's VIP list, spread over 7 levels on 22 Nov); a level includes those below it.
const VIP_BENEFITS: string[][] = [
  ['VIP badge', 'VIP frame', 'Standard entrance'],
  ['5% gift discount', 'Name colour'],
  ['Chat bubble', 'Exclusive emojis', 'Profile theme'],
  ['Profile visitors', 'Fan badge', 'Special gifts'],
  ['Room seat', 'VIP stickers', 'Premium theme'],
  ['Birthday rewards', 'Premium support'],
  ['Priority entry', 'Exclusive badge'],
];

// SVIP's own benefits grid (owner's picture, "VIP / SVIP Benefits"): same icon set as VipTab's VIP
// benefits, renamed where SVIP's art renames them, plus "No Ads Forever" which only SVIP has.
const SVIP_BENEFITS: { title: string; icon: number }[] = [
  { title: 'Premium Badge', icon: require('../../assets/vip/ic_premium_badge.webp') },
  { title: 'Luxury Entrance', icon: require('../../assets/vip/ic_luxury_entrance.webp') },
  { title: 'Profile Frames', icon: require('../../assets/vip/ic_profile_frames.webp') },
  { title: 'Name Effects', icon: require('../../assets/vip/ic_name_effects.webp') },
  { title: 'Chat Bubble', icon: require('../../assets/vip/ic_chat_bubble.webp') },
  { title: 'Exclusive Gifts', icon: require('../../assets/vip/ic_exclusive_gifts.webp') },
  { title: 'Lucky ID', icon: require('../../assets/vip/ic_lucky_id.webp') },
  { title: 'Party Room Themes', icon: require('../../assets/vip/ic_party_themes.webp') },
  { title: 'Priority Support', icon: require('../../assets/vip/ic_priority_support.webp') },
  { title: 'SVIP Badge', icon: require('../../assets/vip/ic_vip_badge.webp') },
  { title: 'Exclusive Privileges', icon: require('../../assets/vip/ic_exclusive_privileges.webp') },
];

const ART = { crown: require('../../assets/flags/crown.png'), orb: require('../../assets/vip/orb.webp'), orbOn: require('../../assets/vip/orb_on.webp') };

type Levels = { level: number; sent: number; recharged: number; progress: number; next_at: number | null; levels: number[] };
type Plan = { months: number; days: number; prices: (number | null)[] };
type Vip = { level: number; expires_at: string | null; daysLeft: number; plans: Plan[]; minWealth: number[]; wealth: number; maxBuyable: number;
  monthly: (number | null)[]; sent: number; recharged: number };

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
  const shop = (v.shop ?? {}) as { plans?: { months?: number; days?: number }[]; prices?: Record<string, unknown[]>; min_wealth?: unknown[] };
  const seven = (a?: unknown[]) => Array.from({ length: 7 }, (_, i) => { const p = a?.[i]; return p == null ? null : Number(p) || null; });
  const plans: Plan[] = (shop.plans ?? []).map((p) => ({ months: Number(p.months), days: Number(p.days), prices: seven(shop.prices?.[String(p.months)]) }))
    .filter((p) => p.months > 0 && p.days > 0);
  const expires = (v.expires_at as string | null) ?? null;
  // Worked out when the data loads (not while drawing), so the page stays pure.
  const daysLeft = expires ? Math.max(0, Math.ceil((new Date(expires).getTime() - Date.now()) / 86_400_000)) : 0;
  return { level: Number(v.level ?? 0), expires_at: expires, daysLeft, plans,
    minWealth: Array.from({ length: 7 }, (_, i) => Number(shop.min_wealth?.[i] ?? 1)), wealth: Number(v.wealth_level ?? 1), maxBuyable: Number(v.max_buyable ?? 0),
    monthly: plans.find((p) => p.months === 1)?.prices ?? seven(), sent: Number(v.sent ?? 0), recharged: Number(v.recharged ?? 0) };
};

export default function VipSvipScreen() {
  return (
    <ForceDark.Provider value>
      <VipSvip />
    </ForceDark.Provider>
  );
}

function VipSvip() {
  const { c, spacing, radius } = useTheme();
  const supabase = useSupabase();
  const { profile } = useProfile();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'vip' | 'svip'>(params.tab === 'svip' ? 'svip' : 'vip');
  const [help, setHelp] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [planM, setPlanM] = useState<number | null>(null);
  // Held across a tap that fails with an unknown outcome (timeout, dropped connection) so a retry
  // reuses the same key instead of risking a second charge; a different level or plan is a
  // different purchase and gets its own key.
  const [key, setKey] = useState(idempotencyKey());

  const { data, error, loading, reload, loadedAt } = useFocusedAsync(async () => {
    const [vip, svip] = await Promise.all([supabase.rpc('my_vip'), supabase.rpc('my_svip')]);
    if (vip.error && svip.error) throw vip.error;
    return { vip: normVip(vip.data), svip: norm(svip.data) };
  }, [], 'vip-svip');

  const vip = data?.vip ?? null;
  const sv = data?.svip ?? null;
  // SVIP: progress toward the next level (recharged or sent, whichever is further).
  const levels = sv?.levels ?? [];
  const amount = sv?.progress ?? 0;
  const level = sv?.level ?? 0;
  const prevAt = level > 0 ? levels[level - 1] ?? 0 : 0;
  const pct = !sv ? 0 : sv.next_at == null ? 100 : Math.max(0, Math.min(100, Math.floor(((amount - prevAt) / Math.max(1, sv.next_at - prevAt)) * 100)));
  const toNext = sv && sv.next_at != null ? Math.max(0, sv.next_at - amount) : 0;
  const sel = pick ?? Math.max(1, Math.min(7, (vip?.level ?? 0) || 1));
  const selLocked = !!vip && sel > vip.maxBuyable;
  const sent = sv?.sent ?? vip?.sent ?? 0;
  const recharged = sv?.recharged ?? vip?.recharged ?? 0;
  const name = profile ? displayName(profile) : '';
  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

  const go = (t: 'vip' | 'svip') => { if (t !== tab) { setTab(t); tapHaptic(); } };
  const pickLevel = (n: number) => { setPick(n); setKey(idempotencyKey()); };
  const pickPlan = (months: number) => { setPlanM(months); setKey(idempotencyKey()); tapHaptic(); };
  // V1 purchase sheet (owner's pick, 22 Nov): the plan card tapped is the one bought; the Purchase
  // button shows the price, so it is the confirmation.
  const priced = (vip?.plans ?? []).filter((pl) => pl.prices[sel - 1]);
  const plan = priced.find((pl) => pl.months === planM) ?? priced.find((pl) => pl.months === 3) ?? priced[0];
  const buy = async () => {
    const price = plan?.prices[sel - 1];
    if (!plan || !price || busy) return;
    setBusy(true);
    try {
      // Held key: a network retry of this same purchase (same level + plan) can never charge twice.
      await rpc(supabase, 'buy_vip', { p_level: sel, p_months: plan.months, p_idempotency_key: key });
      setKey(idempotencyKey()); // done: the next tap is a new purchase
      setPlansOpen(false);
      reload();
    } catch (e) {
      // A definite rejection (e.g. not enough coins) is final: the next tap is a new purchase. An
      // unknown outcome (timeout, dropped connection) keeps this key so a retry can't double-charge.
      if (errorCode(e) !== 'unknown') setKey(idempotencyKey());
      const msg = friendlyError(e);
      if (/enough/i.test(msg)) Alert.alert('Not enough ' + U.spend, msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Recharge', onPress: () => { setPlansOpen(false); router.push('/wallet'); } }]);
      else Alert.alert(`VIP ${sel}`, msg);
    } finally {
      setBusy(false);
    }
  };
  const upgrade = () => (tab === 'vip' ? setPlansOpen(true) : router.push('/'));

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar style="light" />
      {c.aurora && <LinearGradient colors={c.aurora} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }} pointerEvents="none" />}
      <Screen edges={[]} style={{ flex: 1, paddingTop: insets.top }}>
        <Row style={{ paddingHorizontal: spacing[16], paddingBottom: spacing[8], justifyContent: 'space-between' }}>
          <IconButton icon="chevron-back" label="Back" onPress={back} />
          <View style={{ flex: 1, marginHorizontal: spacing[12] }}>
            <Segmented
              options={[{ id: 'vip', label: 'VIP' }, { id: 'svip', label: 'SVIP' }] as const}
              value={tab}
              onChange={go}
            />
          </View>
          <IconButton icon="help-circle-outline" label="How VIP and SVIP work" onPress={() => setHelp(true)} />
        </Row>

        <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, loadedAt })}>
          <ScrollView contentContainerStyle={{ paddingHorizontal: spacing[16], paddingBottom: insets.bottom + spacing[16], gap: spacing[16] }}>
            {tab === 'vip' ? (
              <VipTab width={360} name={name} avatarUrl={profile?.avatar_url} frameId={profile?.active_frame_id} level={vip?.level ?? 0} daysLeft={vip?.daysLeft ?? 0}
                levels={7} sel={sel} onSel={pickLevel} onUpgrade={upgrade} disabled={busy || offline} />
            ) : (
              <>
                {/* You, your SVIP level, member line */}
                <Row gap={spacing[12]}>
                  <Avatar uri={profile?.avatar_url} name={name} size={64} ring={c.gold} />
                  <View style={{ flex: 1, gap: spacing[4] }}>
                    <Text variant="h2" numberOfLines={1}>{name}</Text>
                    <Row gap={spacing[4]}>
                      <Image source={ART.crown} style={{ width: 18, height: 14 }} accessible={false} />
                      <Text color={c.goldText} style={{ fontFamily: fonts.brand, fontSize: 16 }}>{level > 0 ? `SVIP ${level}` : 'No SVIP yet'}</Text>
                    </Row>
                    {level > 0 && (
                      <Row gap={spacing[4]}>
                        <Ionicons name="checkmark-circle" size={14} color={c.violet} />
                        <Text color={c.violetText} variant="caption">You are SVIP member</Text>
                      </Row>
                    )}
                  </View>
                </Row>

                {/* Progress */}
                <Card>
                  <Row gap={spacing[4]} style={{ marginBottom: spacing[12] }}>
                    <Image source={ART.crown} style={{ width: 20, height: 15 }} accessible={false} />
                    <Text variant="h3" color={c.goldText} accessibilityRole="header">Your SVIP Progress</Text>
                  </Row>
                  <Row style={{ justifyContent: 'space-between', marginBottom: spacing[8] }}>
                    <View style={{ gap: spacing[4] }}>
                      <Row gap={spacing[4]}><Coin size={14} /><Text variant="caption" muted>Total Coins Sent</Text></Row>
                      <Text variant="h2" color={c.goldText}>{sent.toLocaleString()}</Text>
                    </View>
                    <View style={{ gap: spacing[4], alignItems: 'flex-end' }}>
                      <Row gap={spacing[4]}><Coin size={14} /><Text variant="caption" muted>Total Coins Recharged</Text></Row>
                      <Text variant="h2">{recharged.toLocaleString()}</Text>
                    </View>
                  </Row>
                  <View style={{ height: 10, borderRadius: radius.pill, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, overflow: 'hidden', marginBottom: spacing[8] }}
                    accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
                    <LinearGradient colors={c.goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${pct}%`, height: '100%' }} />
                  </View>
                  <Text variant="caption" muted>
                    {!sv ? 'SVIP levels are coming soon' : sv.next_at == null ? 'You have reached the top SVIP level' : (
                      <>Recharge or send <Text variant="caption" color={c.goldText}>{toNext.toLocaleString()}</Text> more {U.spend} to reach <Text variant="caption" color={c.goldText}>{`SVIP ${level + 1}`}</Text></>
                    )}
                  </Text>
                </Card>

                {/* Level orbs */}
                {levels.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing[12], paddingVertical: spacing[4] }}>
                    {levels.map((th, i) => {
                      const n = i + 1;
                      const on = n === level;
                      const reached = level >= n;
                      return (
                        <View key={n} accessible accessibilityLabel={`SVIP ${n}, ${short(th)}${reached ? ', yours' : ''}`} style={{ alignItems: 'center', width: on ? 88 : 72, gap: spacing[4] }}>
                          <View style={{ width: on ? 88 : 72, height: on ? 100 : 82, opacity: on || reached || n === level + 1 ? 1 : 0.6 }}>
                            <Image source={on ? ART.orbOn : ART.orb} style={{ width: '100%', height: '100%' }} contentFit="contain" accessible={false} />
                            <View style={{ position: 'absolute', left: 0, right: 0, top: on ? 50 : 46, alignItems: 'center' }}>
                              <Text color={on ? c.goldText : c.text} style={{ fontFamily: fonts.brand, fontSize: on ? 15 : 13 }}>{`SVIP${n}`}</Text>
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[4], paddingHorizontal: spacing[8], paddingVertical: spacing[4], borderRadius: radius.pill,
                            backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.goldBorder }}>
                            <Coin size={11} />
                            <Text numberOfLines={1} variant="caption" style={{ fontWeight: '700' }}>{short(th)}</Text>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                )}

                {/* Benefits grid (owner's "VIP / SVIP Benefits" artwork) */}
                <Card>
                  <Row gap={spacing[4]} style={{ marginBottom: spacing[12] }}>
                    <Image source={ART.crown} style={{ width: 20, height: 15 }} accessible={false} />
                    <Text variant="h3" color={c.goldText} accessibilityRole="header">VIP / SVIP Benefits</Text>
                  </Row>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[8] }}>
                    {SVIP_BENEFITS.map((b) => (
                      <View key={b.title} style={{ width: '31%', alignItems: 'center', gap: spacing[4], paddingVertical: spacing[12], borderRadius: radius[12],
                        backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
                        <Image source={b.icon} style={{ width: 36, height: 26 }} contentFit="contain" accessible={false} />
                        <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center' }}>{b.title}</Text>
                      </View>
                    ))}
                    <View style={{ width: '31%', alignItems: 'center', gap: spacing[4], paddingVertical: spacing[12], borderRadius: radius[12],
                      backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
                      <Ionicons name="infinite" size={26} color={c.violet} />
                      <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center' }}>No Ads Forever</Text>
                    </View>
                  </View>
                </Card>

                {/* Upgrade */}
                <Button title="Upgrade to SVIP" variant="gold" icon={<Ionicons name="chevron-forward" size={18} color={c.onGold} />} onPress={upgrade} disabled={busy || offline} />
                <Text variant="caption" muted style={{ textAlign: 'center' }}>
                  Sent <Text variant="caption" color={c.goldText}>{sent.toLocaleString()}</Text> · Recharged <Text variant="caption" color={c.goldText}>{recharged.toLocaleString()}</Text> {U.Spend}
                  {sv?.next_at != null && <>{'\n'}<Text variant="caption" color={c.goldText}>{toNext.toLocaleString()}</Text> {U.Spend} remaining to reach <Text variant="caption" color={c.goldText}>{`SVIP${level + 1}`}</Text></>}
                </Text>
              </>
            )}
          </ScrollView>
        </StateView>
      </Screen>

      {/* Purchase VIP: owner's pick V1 "plan cards in a row" (22 Nov) */}
      <Sheet visible={plansOpen} onClose={() => setPlansOpen(false)} title={`Purchase VIP ${sel}`}>
        <View style={{ gap: spacing[16] }}>
          {selLocked ? (
            <Text>{`VIP ${sel} needs Wealth level ${vip?.minWealth[sel - 1]}. You are Wealth level ${vip?.wealth}. Send gifts to level up, or pick VIP ${vip?.maxBuyable || 1}.`}</Text>
          ) : priced.length === 0 ? (
            <Text muted>{`VIP ${sel} is not on sale yet.`}</Text>
          ) : (
            <>
              <Row gap={spacing[8]}>
                {priced.map((pl) => {
                  const price = pl.prices[sel - 1] as number;
                  const base = vip?.monthly[sel - 1];
                  const save = base && pl.months > 1 ? Math.round((1 - price / (base * pl.months)) * 100) : 0;
                  const on = pl.months === plan?.months;
                  const len = pl.months === 1 ? '1 month' : `${pl.months} months`;
                  return (
                    <PressScale key={pl.months} onPress={() => pickPlan(pl.months)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                      accessibilityLabel={`${len}, ${units(price)}${save > 0 ? `, save ${save}%` : ''}`}
                      style={{ flex: 1, borderRadius: radius[16], borderWidth: on ? 2 : 1, borderColor: on ? c.goldBorder : c.glassEdge, backgroundColor: on ? c.goldSurface : c.glassFill, overflow: 'hidden' }}>
                      <View style={{ alignItems: 'center', gap: spacing[8], paddingTop: spacing[16], paddingBottom: spacing[12], paddingHorizontal: spacing[4] }}>
                        <Text variant="label" color={on ? c.goldText : c.textMuted}>{len}</Text>
                        <Row gap={spacing[4]}>
                          <Coin size={13} />
                          <Text numberOfLines={1} adjustsFontSizeToFit color={on ? c.goldText : c.text} style={{ fontFamily: fonts.brand, fontSize: 19 }}>{price.toLocaleString()}</Text>
                        </Row>
                      </View>
                      <View style={{ backgroundColor: on ? c.goldBorder : c.glassEdge, paddingVertical: spacing[8], alignItems: 'center' }}>
                        <Text variant="caption" color={on ? c.onGold : c.textMuted} style={{ fontWeight: '700' }}>{`${Math.round(price / pl.months).toLocaleString()}/month`}</Text>
                      </View>
                      {save > 0 && (
                        <View style={{ position: 'absolute', top: -9, alignSelf: 'center', paddingHorizontal: spacing[8], paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.success }}>
                          <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '700' }}>{`Save ${save}%`}</Text>
                        </View>
                      )}
                    </PressScale>
                  );
                })}
              </Row>

              <View style={{ gap: spacing[8], padding: spacing[12], borderRadius: radius[16], backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
                <Text variant="label" color={c.goldText}>{`VIP ${sel} benefits`}</Text>
                <Text variant="caption">{VIP_BENEFITS.slice(0, sel).flat().join(' · ')}</Text>
                <Text variant="caption" muted>Benefits are being added step by step; some are coming soon.</Text>
              </View>

              <Button
                title={busy ? 'Buying…' : `Purchase · ${(plan?.prices[sel - 1] ?? 0).toLocaleString()}`}
                variant="gold"
                loading={busy}
                icon={<Image source={ART.crown} style={{ width: 24, height: 18 }} accessible={false} />}
                onPress={() => void buy()}
                disabled={busy || offline || !plan}
                accessibilityLabel={plan ? `Purchase VIP ${sel} for ${plan.months === 1 ? '1 month' : `${plan.months} months`}, ${units(plan.prices[sel - 1] as number)}` : 'Purchase'}
              />
              <Text variant="caption" muted style={{ textAlign: 'center' }}>
                {`Paid from your ${U.spendOne} balance.${vip && vip.level === sel ? ' Buying again adds the time to what you have left.' : ''}`}
              </Text>
            </>
          )}
        </View>
      </Sheet>

      <Sheet visible={help} onClose={() => setHelp(false)} title="VIP and SVIP">
        <View style={{ gap: spacing[12] }}>
          <Text><Text style={{ fontFamily: fonts.bold }}>VIP</Text> is bought with {U.spend} for 1, 3 or 12 months. Your Wealth level decides which VIP you can buy (Wealth level 1–9: VIP 1, 10+: VIP 2, and so on). Buying the same level again adds the time.</Text>
          <Text><Text style={{ fontFamily: fonts.bold }}>SVIP</Text> is earned: recharge {U.spend} or send them in gifts, whichever is more counts.{sv?.levels.length ? ` SVIP 1 starts at ${sv.levels[0].toLocaleString()}.` : ''}</Text>
          <Text variant="caption" muted>Refunded purchases and gifts don&apos;t count. Benefits are added level by level; some are still coming.</Text>
        </View>
      </Sheet>
    </View>
  );
}
