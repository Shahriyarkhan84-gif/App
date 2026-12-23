import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, View } from 'react-native';

import { GlassBlur, Row, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import {
  cardFace, CHIPS, revealedCount, SEATS, secondsUntil, shortPoints, XYZ_CURRENCY, XYZ_LABEL, XYZ_RULES, type Seat, type XyzState,
} from '@/lib/xyz';

/** Figma "X / Y / Z game · redesign", R3 Floating glass (with chips, ring timer, history button). */
const WIN = '#FACC15';
const PICK = '#22D3EE';
const DIAMOND = '#7DD3FC';
const CHIP_COLOR = ['#38BDF8', '#5AA2F0', '#2DD4BF', '#FBBF24'] as const;
const HIST_COLOR: Record<Seat, string> = { X: '#38BDF8', Y: '#22D3EE', Z: '#FBBF24' };
const CARD_BACK = ['rgba(255,255,255,0.28)', 'rgba(255,255,255,0.1)'] as const;
const POLL_MS = 2000;
const CURRENCY_ICON = XYZ_CURRENCY === 'diamonds' ? 'diamond' : 'sparkles';
/** Height the live room keeps free above the game (the chat sits on top of it). */
export const XYZ_PANEL_HEIGHT = 300;

/**
 * X · Y · Z mini game for the live room: the server deals, hides the cards until the 30 s are up,
 * takes the stake and pays 2.9x back. Real Zynalive diamonds on web; free game points on the native
 * app (owner, 23 Dec 2026 — see XYZ_CURRENCY in lib/xyz.ts). Record: X · Y · Z columns, Win / Fail
 * per round, newest on top.
 */
export function XyzGame({ onClose, bottomInset }: { onClose: () => void; bottomInset: number }) {
  const supabase = useSupabase();
  const offline = useOffline();
  const [state, setState] = useState<XyzState | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [offset, setOffset] = useState(0); // server clock − phone clock
  const [now, setNow] = useState(() => Date.now());
  const [chip, setChip] = useState(1);
  const [betting, setBetting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const s = await rpc<XyzState>(supabase, 'xyz_state');
      setOffset(new Date(s.now).getTime() - Date.now());
      setState(s);
      setError(null);
    } catch (e) {
      setError(e as Error);
    } finally {
      busy.current = false;
    }
  }, [supabase]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const poll = setInterval(() => void load(), POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(tick); };
  }, [load]);

  const serverNow = now + offset;
  // Ask again the moment bets close (for the cards) and the moment the round ends (next round).
  const closeAt = state ? new Date(state.picks_close_at).getTime() : 0;
  const endAt = state ? new Date(state.ends_at).getTime() : 0;
  const needsCards = !!state && state.phase === 'pick' && serverNow >= closeAt;
  const needsNext = !!state && serverNow >= endAt;
  useEffect(() => {
    if (!needsCards && !needsNext) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [needsCards, needsNext, load]);

  const picking = !!state && state.phase === 'pick' && serverNow < closeAt;
  const shown = state?.cards ? revealedCount(state.picks_close_at, serverNow) : 0;
  const allShown = shown >= 9;

  const bet = async (seat: Seat) => {
    if (!state || !picking || betting) return;
    const amount = CHIPS[chip];
    setBetting(true);
    try {
      const balance = await rpc<number>(supabase, 'xyz_bet', { p_seat: seat, p_amount: amount, p_currency: XYZ_CURRENCY });
      setState((s) => (s ? {
        ...s, [XYZ_CURRENCY]: balance,
        my_bet: { seat, amount: (s.my_bet?.amount ?? 0) + amount },
        totals: { ...s.totals, [seat]: s.totals[seat] + amount },
      } : s));
    } catch (e) {
      Alert.alert("Couldn't place it", friendlyError(e));
    } finally {
      setBetting(false);
    }
  };

  // The ring: seconds left to bet (blue), then seconds to the next round (gold) once the cards are out.
  const ring = !state ? null : picking
    ? { value: secondsUntil(state.picks_close_at, serverNow), of: 30, label: 'sec', color: PICK }
    : allShown
      ? { value: secondsUntil(state.ends_at, serverNow), of: 10, label: 'next', color: WIN }
      : { value: 0, of: 30, label: 'cards', color: '#5AA2F0' };

  // Balance shown: the wallet (web) or free points (native) balance from the server; after a win this
  // round it already includes the payout.
  const balance = state ? (XYZ_CURRENCY === 'diamonds' ? (state.diamonds ?? state.points) : state.points) : null;
  const lastHere = state?.last && state.last.round_no === state.round_no ? state.last : null;

  return (
    <View accessibilityLabel="X Y Z game" pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: XYZ_PANEL_HEIGHT + bottomInset, paddingBottom: bottomInset + 8, paddingHorizontal: 12, justifyContent: 'flex-end', gap: 10 }}>
      {/* Grab handle: tap to close (the panel has no title bar). */}
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the game" hitSlop={10} style={{ position: 'absolute', top: 0, alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 24 }}>
        <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' }} />
      </Pressable>
      {/* A clear way out: round close button top left (the rail buttons hide while the game is open). */}
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the game" hitSlop={8}
        style={{ position: 'absolute', left: 12, top: 14, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,16,32,0.75)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' }}>
        <Ionicons name="chevron-down" size={20} color="#fff" />
      </Pressable>
      {ring && (
        <Pressable onPress={() => Alert.alert('How to play', XYZ_RULES)} accessibilityRole="button" accessibilityLabel={`${ring.value} seconds${ring.label === 'next' ? ' to the next round' : ' left'}. Rules`}
          style={{ position: 'absolute', right: 12, top: 4 }}>
          <TimerRing {...ring} />
        </Pressable>
      )}

      {!state ? (
        <View style={{ height: 150, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.35)' }}>
          {error || offline ? (
            <Pressable onPress={() => void load()} accessibilityRole="button" style={{ padding: 12 }}>
              <Text variant="bodySmall" color="#fff" style={{ textAlign: 'center' }}>{offline ? "You're offline." : "Couldn't load the game."} Tap to try again.</Text>
            </Pressable>
          ) : <ActivityIndicator color="#fff" />}
        </View>
      ) : (
        <Row gap={6} style={{ alignItems: 'stretch' }}>
          {SEATS.map((s, i) => {
            const winner = allShown && state.winner === s;
            const loser = allShown && !!state.winner && state.winner !== s;
            const seatShown = Math.max(0, Math.min(3, shown - i * 3));
            const mine = state.my_bet?.seat === s;
            return (
              <Pressable key={s} onPress={() => void bet(s)} disabled={!picking || betting}
                accessibilityRole="button" accessibilityState={{ selected: mine, disabled: !picking }}
                accessibilityLabel={`${s}${mine ? `, your ${state.my_bet!.amount} ${XYZ_LABEL.toLowerCase()}` : ''}, ${state.totals[s]} ${XYZ_LABEL.toLowerCase()} on it${seatShown === 3 && state.hands ? `, ${state.hands[i]}` : ''}${winner ? ', winner' : ''}`}
                style={{
                  flex: 1, borderRadius: 20, overflow: 'visible', opacity: loser ? 0.5 : 1,
                  borderWidth: winner ? 2.5 : mine ? 2 : 1, borderColor: winner ? WIN : mine ? '#fff' : 'rgba(255,255,255,0.3)',
                  ...(winner ? { shadowColor: WIN, shadowOpacity: 0.6, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 8 } : null),
                }}>
                <View style={{ borderRadius: 19, overflow: 'hidden', padding: 8, gap: 8, backgroundColor: winner ? 'rgba(250,204,21,0.4)' : 'rgba(255,255,255,0.12)' }}>
                  <GlassBlur intensity={30} tint="dark" />
                  <Row gap={4}>
                    <Text variant="label" color="#fff" style={{ fontSize: 20, lineHeight: 24 }}>{s}</Text>
                    <View style={{ flex: 1 }} />
                    {mine && !allShown && <Ionicons name="checkmark" size={18} color="#fff" />}
                  </Row>
                  <View>
                    <Row gap={3} style={{ justifyContent: 'center' }}>
                      {[0, 1, 2].map((k) => <PlayingCard key={k} card={state.cards ? state.cards[i * 3 + k] : null} shown={k < seatShown} glow={winner} />)}
                    </Row>
                    {seatShown === 3 && state.hands && (
                      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 2, alignItems: 'center' }}>
                        <View style={{ paddingHorizontal: 10, height: 20, borderRadius: 10, justifyContent: 'center', backgroundColor: winner ? WIN : 'rgba(0,0,0,0.6)' }}>
                          <Text variant="caption" color={winner ? '#1F1300' : '#fff'} style={{ fontSize: 11, fontWeight: '800' }}>{state.hands[i]}</Text>
                        </View>
                      </View>
                    )}
                  </View>
                  <Row gap={3} style={{ justifyContent: 'center' }}>
                    <Ionicons name={CURRENCY_ICON} size={10} color={DIAMOND} />
                    <Text variant="caption" color="rgba(255,255,255,0.85)" style={{ fontSize: 11, fontWeight: '700' }}>{shortPoints(state.totals[s])}</Text>
                  </Row>
                </View>
                {mine && (
                  <View style={{ position: 'absolute', top: -11, alignSelf: 'center', paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center', backgroundColor: '#5AA2F0', borderWidth: 1.5, borderColor: '#fff' }}>
                    <Row gap={3}>
                      <Ionicons name={CURRENCY_ICON} size={10} color="#fff" />
                      <Text variant="caption" color="#fff" style={{ fontSize: 11, fontWeight: '800' }}>{shortPoints(state.my_bet!.amount)}</Text>
                    </Row>
                  </View>
                )}
              </Pressable>
            );
          })}
        </Row>
      )}

      {/* Balance on the left (diamonds: tap to recharge; points: not purchasable, so no link), chips, history button. */}
      <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.45)', padding: 8 }}>
        <GlassBlur intensity={30} tint="dark" />
        <Row gap={6}>
          <Pressable onPress={XYZ_CURRENCY === 'diamonds' ? () => router.push('/wallet') : undefined} disabled={XYZ_CURRENCY !== 'diamonds'}
            accessibilityRole={XYZ_CURRENCY === 'diamonds' ? 'link' : 'text'}
            accessibilityLabel={`${balance === null ? XYZ_LABEL : `${balance.toLocaleString()} ${XYZ_LABEL.toLowerCase()}`}${XYZ_CURRENCY === 'diamonds' ? '. Recharge' : ''}`}
            style={{ minWidth: 92, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)' }}>
            <Row gap={4}>
              <Ionicons name={CURRENCY_ICON} size={11} color={DIAMOND} />
              <Text variant="caption" color="rgba(255,255,255,0.65)" style={{ fontSize: 10 }}>{XYZ_LABEL}</Text>
            </Row>
            <Text variant="label" color={WIN} style={{ fontSize: 15, fontVariant: ['tabular-nums'] }}>{balance === null ? '—' : balance.toLocaleString()}</Text>
            {lastHere && allShown && (
              <Text variant="caption" color={lastHere.payout > 0 ? '#34D399' : '#F87171'} style={{ fontSize: 10, fontWeight: '700' }}>
                {lastHere.payout > 0 ? `+${lastHere.payout.toLocaleString()}` : `−${lastHere.amount.toLocaleString()}`}
              </Text>
            )}
          </Pressable>
          <Row gap={4} style={{ flex: 1, justifyContent: 'space-evenly' }}>
            {CHIPS.map((v, i) => {
              const on = chip === i;
              return (
                <Pressable key={v} onPress={() => setChip(i)} accessibilityRole="button" accessibilityLabel={`Chip ${v} diamonds`} accessibilityState={{ selected: on }}
                  style={{
                    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: CHIP_COLOR[i],
                    borderWidth: on ? 3 : 1.5, borderColor: on ? '#fff' : 'rgba(255,255,255,0.5)', borderStyle: on ? 'solid' : 'dashed',
                    transform: [{ translateY: on ? -3 : 0 }],
                    ...(on ? { shadowColor: CHIP_COLOR[i], shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 } : null),
                  }}>
                  <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' }}>
                    <Text variant="caption" color="#fff" style={{ fontSize: v >= 100000 ? 10 : 12, fontWeight: '800' }}>{shortPoints(v)}</Text>
                  </View>
                </Pressable>
              );
            })}
          </Row>
          <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" accessibilityLabel="History"
            style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' }}>
            <Ionicons name="time-outline" size={22} color="#fff" />
            {!!state?.history.length && (
              <View style={{ position: 'absolute', top: -3, right: -3, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, backgroundColor: WIN, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="caption" color="#1F1300" style={{ fontSize: 9, fontWeight: '800' }}>{state.history.length}</Text>
              </View>
            )}
          </Pressable>
        </Row>
      </View>

      <Sheet visible={historyOpen} onClose={() => setHistoryOpen(false)} title="Record" tone="live">
        <Text variant="caption" color="rgba(255,255,255,0.55)" style={{ marginBottom: 10 }}>Last {state ? state.history.length : 0} rounds, newest on top. White ring = your bet.</Text>
        <History history={state ? (allShown || picking ? state.history : state.history.filter((h) => h.round_no !== state.round_no)) : []} />
      </Sheet>
    </View>
  );
}

/** Countdown ring made of 30 ticks (no SVG): lit ticks are the time left. */
function TimerRing({ value, of, label, color }: { value: number; of: number; label: string; color: string }) {
  const size = 56;
  const ticks = 30;
  const lit = Math.round((value / of) * ticks);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(11,16,32,0.85)', alignItems: 'center', justifyContent: 'center', shadowColor: color, shadowOpacity: 0.6, shadowRadius: 12, shadowOffset: { width: 0, height: 0 }, elevation: 6 }}>
      {Array.from({ length: ticks }, (_, i) => {
        const a = (i / ticks) * Math.PI * 2 - Math.PI / 2;
        const r = size / 2 - 4;
        return (
          <View key={i} style={{
            position: 'absolute', width: 3, height: 6, borderRadius: 1.5,
            left: size / 2 + r * Math.cos(a) - 1.5, top: size / 2 + r * Math.sin(a) - 3,
            transform: [{ rotate: `${(i / ticks) * 360}deg` }],
            backgroundColor: i < lit ? color : 'rgba(255,255,255,0.15)',
          }} />
        );
      })}
      <Text variant="label" color="#fff" style={{ fontSize: 18, lineHeight: 20, fontVariant: ['tabular-nums'] }}>{label === 'cards' ? '…' : value}</Text>
      <Text variant="caption" color="rgba(255,255,255,0.7)" style={{ fontSize: 8, lineHeight: 10 }}>{label}</Text>
    </View>
  );
}

/** A card that turns over in its own place when `shown` becomes true. */
function PlayingCard({ card, shown, glow }: { card: number | null; shown: boolean; glow: boolean }) {
  const [flip] = useState(() => new Animated.Value(shown ? 1 : 0));
  const [face, setFace] = useState(shown);
  useEffect(() => {
    if (shown === face) return;
    Animated.timing(flip, { toValue: 0.5, duration: 140, useNativeDriver: true }).start(() => {
      setFace(shown);
      Animated.timing(flip, { toValue: shown ? 1 : 0, duration: 140, useNativeDriver: true }).start();
    });
  }, [shown, face, flip]);
  const scaleX = flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 1] });
  const f = face && card !== null ? cardFace(card) : null;
  return (
    <Animated.View style={{ width: 30, height: 44, transform: [{ scaleX }] }}>
      {f ? (
        <View style={{ flex: 1, borderRadius: 5, backgroundColor: '#fff', padding: 3, justifyContent: 'space-between', borderWidth: glow ? 2 : 0, borderColor: WIN }}>
          <Text variant="caption" color={f.red ? '#E11D48' : '#111827'} style={{ fontSize: 11, lineHeight: 12, fontWeight: '800' }}>{f.rank}</Text>
          <Text variant="caption" color={f.red ? '#E11D48' : '#111827'} style={{ fontSize: 15, lineHeight: 17, textAlign: 'center' }}>{f.suit}</Text>
        </View>
      ) : (
        <LinearGradient colors={CARD_BACK} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={{ flex: 1, borderRadius: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="caption" color="rgba(255,255,255,0.9)" style={{ fontWeight: '800' }}>Z</Text>
        </LinearGradient>
      )}
    </Animated.View>
  );
}

/** Vertical record (owner, 19 Nov, from his reference): X · Y · Z columns, one row per round with Win
 *  or Fail on every seat, newest on top with a NEW tag. The seat you bet on that round has a white
 *  ring. */
function History({ history }: { history: XyzState['history'] }) {
  const rows = [...history].reverse();
  if (rows.length === 0) return <Text variant="caption" color="rgba(255,255,255,0.6)">No rounds yet.</Text>;
  return (
    <View>
      <Row gap={0} style={{ paddingLeft: 28, paddingBottom: 8 }}>
        {SEATS.map((s) => (
          <View key={s} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: HIST_COLOR[s] }}>
              <Text variant="label" color="#0B1020" style={{ fontSize: 20, lineHeight: 24 }}>{s}</Text>
            </View>
          </View>
        ))}
      </Row>
      <ScrollView style={{ maxHeight: 440 }}>
        {rows.map((h, i) => (
          <View key={h.round_no} accessibilityLabel={`${i === 0 ? 'Newest. ' : ''}${h.winner} won${h.my_seat ? `, you bet on ${h.my_seat}` : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
            <View style={{ width: 28, alignItems: 'flex-start' }}>
              {i === 0 && (
                <View style={{ backgroundColor: WIN, borderRadius: 4, paddingHorizontal: 3, paddingVertical: 2 }}>
                  <Text variant="caption" color="#1F1300" style={{ fontSize: 8, lineHeight: 9, fontWeight: '800' }}>NEW</Text>
                </View>
              )}
            </View>
            {SEATS.map((s) => {
              const won = h.winner === s;
              const mine = h.my_seat === s;
              return (
                <View key={s} style={{ flex: 1, alignItems: 'center' }}>
                  <View style={{
                    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: won ? '#E5484D' : 'rgba(255,255,255,0.18)', borderWidth: mine ? 2 : 0, borderColor: '#fff',
                  }}>
                    <Text variant="caption" color={won ? '#fff' : 'rgba(255,255,255,0.75)'} style={{ fontSize: 13, fontWeight: '800' }}>{won ? 'Win' : 'Fail'}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
