import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@clerk/clerk-expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tapHaptic } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Row, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { PRIVILEGES, SVIP_LEVELS, svipProgress } from '@/lib/svip';
import { fonts } from '@/lib/theme';

// Figma "SVIP · earned levels": night background with gold, a status card with the medal and
// progress, V1–V6 chips and the six perks.
const BG = '#070A18';
const GOLD: [string, string] = ['#FDE68A', '#F59E0B'];
const GOLD_DEEP: [string, string] = ['#FDE68A', '#D97706'];
const INK = '#3B2300';
const CARD = 'rgba(255,255,255,0.07)';
const EDGE = 'rgba(255,255,255,0.12)';

/** SVIP: a permanent level (V1–V6) from the diamonds you buy, and what each level unlocks. */
export default function SvipScreen() {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<number | null>(null);

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    // Your own purchases only (RLS: own coin ledger). Refunds and chargebacks take diamonds back off.
    const { data, error } = await supabase.from('coin_transactions').select('delta,kind').eq('user_id', userId!).in('kind', ['purchase', 'refund', 'chargeback']);
    if (error) throw error;
    return Math.max(0, (data ?? []).reduce((n, t) => n + Number(t.delta), 0));
  }, [userId], 'svip');

  const bought = data ?? 0;
  const p = svipProgress(bought);
  const shownLevel = picked ?? Math.max(1, p.level);
  const shown = SVIP_LEVELS[shownLevel - 1];
  const unlocked = PRIVILEGES.filter((x) => x.from <= p.level).length;
  const target = p.next ?? p.current;

  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Warm glow at the top, a cool one lower down. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: -160, left: -40, right: -40, height: 340, borderRadius: 200, backgroundColor: 'rgba(180,83,9,0.28)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 420, right: -120, width: 320, height: 320, borderRadius: 160, backgroundColor: 'rgba(30,58,138,0.3)' }} />

      <Row style={{ paddingTop: insets.top + 6, paddingHorizontal: 12, height: insets.top + 52, justifyContent: 'space-between' }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color="#fff" />
        </Pressable>
        <Text color={GOLD[0]} style={{ fontFamily: fonts.brand, fontSize: 22 }} accessibilityRole="header">SVIP</Text>
        <Pressable onPress={() => router.push('/vip')} accessibilityRole="button" accessibilityLabel="VIP membership"
          style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' }}>
          <Text variant="caption" color="#7DD3FC" style={{ fontFamily: fonts.bold }}>VIP</Text>
        </Pressable>
      </Row>

      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100, gap: 18, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          {/* Your level */}
          <View style={{ borderRadius: 26, padding: 18, gap: 14, backgroundColor: CARD, borderWidth: 1.5, borderColor: 'rgba(253,230,138,0.55)' }}>
            <Row gap={16}>
              <Medal level={p.level} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text color="#fff" style={{ fontFamily: fonts.brand, fontSize: 22 }}>{p.level ? `SVIP ${p.level}` : 'Not SVIP yet'}</Text>
                <Text variant="caption" color="#CBD5E1">Permanent · from {U.spend} you buy</Text>
              </View>
            </Row>
            {target && (
              <View style={{ gap: 6 }}>
                <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(p.progress * 100) }}
                  style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                  <LinearGradient colors={GOLD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${Math.round(p.progress * 100)}%`, height: '100%' }} />
                </View>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="caption" color={GOLD[0]} style={{ fontFamily: fonts.bold }}>{bought.toLocaleString()} / {target.need.toLocaleString()} {U.spend}</Text>
                  <Text variant="caption" color="#94A3B8">{p.next ? `${p.toNext.toLocaleString()} to V${p.next.level}` : 'Top level'}</Text>
                </Row>
              </View>
            )}
          </View>

          {/* Levels */}
          <View style={{ gap: 8 }}>
            <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
              {SVIP_LEVELS.map((l) => {
                const here = l.level === shownLevel;
                const got = l.level <= p.level;
                return (
                  <Pressable key={l.level} onPress={() => { setPicked(l.level); tapHaptic(); }} accessibilityRole="tab" accessibilityState={{ selected: here }}
                    accessibilityLabel={`V${l.level}${got ? ', reached' : ''}`} style={{ borderRadius: 16, overflow: 'hidden' }}>
                    {here ? (
                      <LinearGradient colors={GOLD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
                        <Text variant="label" color={INK}>V{l.level}</Text>
                      </LinearGradient>
                    ) : (
                      <View style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: got ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)', backgroundColor: got ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.04)' }}>
                        <Text variant="label" color={got ? '#fff' : '#64748B'}>V{l.level}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
            {shown && (
              <Text variant="caption" color="#94A3B8" style={{ textAlign: 'center' }}>
                V{shown.level} · {shown.need.toLocaleString()} {U.spend} · {shown.tagline}
              </Text>
            )}
          </View>

          {/* Perks */}
          <Text color={GOLD[0]} style={{ fontFamily: fonts.brand, fontSize: 17, textAlign: 'center' }}>Your SVIP perks {unlocked}/{PRIVILEGES.length}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {PRIVILEGES.map((pr) => {
              const on = pr.from <= p.level;
              return (
                <View key={pr.id} accessible accessibilityLabel={`${pr.title}, ${on ? 'unlocked' : `unlocks at V${pr.from}`}. ${pr.body}`}
                  style={{ width: '48%', flexGrow: 1, minHeight: 84, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20,
                    backgroundColor: on ? CARD : 'rgba(255,255,255,0.035)', borderWidth: 1, borderColor: on ? EDGE : 'rgba(255,255,255,0.05)' }}>
                  {on ? (
                    <LinearGradient colors={GOLD_DEEP} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={pr.icon} size={22} color={INK} />
                    </LinearGradient>
                  ) : (
                    <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' }}>
                      <Ionicons name={pr.icon} size={22} color="#64748B" />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text variant="label" color={on ? '#fff' : 'rgba(255,255,255,0.45)'} style={{ fontSize: 13 }}>{pr.title}</Text>
                    <Text variant="caption" color={on ? '#86EFAC' : '#64748B'} style={{ fontSize: 11 }}>{on ? 'Unlocked' : `Unlocks at V${pr.from}`}</Text>
                  </View>
                  {!on && <Ionicons name="lock-closed" size={12} color="#64748B" style={{ position: 'absolute', top: 10, right: 12 }} />}
                </View>
              );
            })}
          </View>

          <View style={{ padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
            <Text variant="caption" color="#CBD5E1" style={{ lineHeight: 18 }}>
              SVIP never expires: it comes from {U.spend} you buy. Perks show on your profile and in live rooms as they roll out.
            </Text>
          </View>
        </ScrollView>
      </StateView>

      {p.level < SVIP_LEVELS.length && (
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
          <Pressable onPress={() => router.push('/wallet')} accessibilityRole="button" accessibilityLabel={`Buy ${U.spend} to level up`}
            style={{ borderRadius: 28, shadowColor: '#F59E0B', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
            <LinearGradient colors={GOLD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="label" color={INK} style={{ fontSize: 17 }}>Buy {U.spend} to level up</Text>
            </LinearGradient>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** Gold hexagon medal with the level (three rotated bars make the hexagon). */
function Medal({ level }: { level: number }) {
  const w = 72;
  const h = Math.round(w * 0.577);
  const color = level ? '#F59E0B' : '#334155';
  return (
    <View accessible accessibilityLabel={level ? `SVIP level ${level}` : 'No SVIP level yet'} style={{ width: w, height: w, alignItems: 'center', justifyContent: 'center',
      shadowColor: '#D97706', shadowOpacity: level ? 0.6 : 0, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } }}>
      {[0, 60, -60].map((r) => (
        <View key={r} style={{ position: 'absolute', width: h, height: w, backgroundColor: color, borderRadius: 4, transform: [{ rotate: `${r + 90}deg` }] }} />
      ))}
      <View style={{ position: 'absolute', top: 6, width: h, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.22)' }} />
      <Text color={level ? INK : '#94A3B8'} style={{ fontFamily: fonts.brand, fontSize: 24 }}>{level ? `V${level}` : '—'}</Text>
    </View>
  );
}
