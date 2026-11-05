import { useCallback, useEffect, useRef, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, Animated, Pressable, View } from 'react-native';

import { Row, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { cardFace, handLetter, pickShares, revealedCount, SEATS, secondsUntil, XYZ_RULES, type Seat, type XyzState } from '@/lib/xyz';

/** Seat colours (Figma "X · Y · Z mini game", option A). */
const SEAT_COLOR: Record<Seat, string> = { X: '#0EA5E9', Y: '#A855F7', Z: '#F59E0B' };
const WIN = '#FACC15';
const CARD_BACK = ['#075985', '#7C3AED'] as const;
const POLL_MS = 2000;
/** Height the live room keeps free above the panel (chat sits on top of it). */
export const XYZ_PANEL_HEIGHT = 318;

/**
 * X · Y · Z mini game panel for the live room (Figma option A "Compact strip"). Free, points only:
 * the server deals, hides the cards until the 30 s are up and gives out the points.
 */
export function XyzGame({ onClose, bottomInset }: { onClose: () => void; bottomInset: number }) {
  const supabase = useSupabase();
  const offline = useOffline();
  const [state, setState] = useState<XyzState | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [offset, setOffset] = useState(0); // server clock − phone clock
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<Seat | null>(null);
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
  // Ask again the moment picks close (for the cards) and the moment the round ends (next round).
  const closeAt = state ? new Date(state.picks_close_at).getTime() : 0;
  const endAt = state ? new Date(state.ends_at).getTime() : 0;
  const needsCards = !!state && state.phase === 'pick' && serverNow >= closeAt;
  const needsNext = !!state && serverNow >= endAt;
  useEffect(() => {
    if (!needsCards && !needsNext) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [needsCards, needsNext, load]);

  const pick = async (seat: Seat) => {
    if (!state || state.phase !== 'pick' || serverNow >= closeAt || pending) return;
    setPending(seat);
    try {
      await rpc(supabase, 'xyz_pick', { p_seat: seat });
      setState((s) => (s ? { ...s, my_pick: seat, counts: { ...s.counts, [seat]: s.counts[seat] + (s.my_pick === seat ? 0 : 1), ...(s.my_pick && s.my_pick !== seat ? { [s.my_pick]: Math.max(0, s.counts[s.my_pick] - 1) } : {}) } } : s));
    } catch (e) {
      Alert.alert("Couldn't pick", friendlyError(e));
    } finally {
      setPending(null);
    }
  };

  const picking = !!state && state.phase === 'pick' && serverNow < closeAt;
  const shown = state?.cards ? revealedCount(state.picks_close_at, serverNow) : 0;
  const allShown = shown >= 9;
  const shares = state ? pickShares(state.counts) : { X: 0, Y: 0, Z: 0 };
  const myPick = pending ?? state?.my_pick ?? null;

  let timer: { label: string; bg: string; fg: string };
  if (!state || picking) timer = { label: `⏱ 0:${String(state ? secondsUntil(state.picks_close_at, serverNow) : 30).padStart(2, '0')}`, bg: 'rgba(14,165,233,0.45)', fg: '#fff' };
  else if (!allShown) timer = { label: 'Showing cards…', bg: 'rgba(168,85,247,0.4)', fg: '#fff' };
  else timer = { label: `Next 0:${String(secondsUntil(state.ends_at, serverNow)).padStart(2, '0')}`, bg: 'rgba(250,204,21,0.22)', fg: WIN };

  return (
    <View
      accessibilityLabel="X Y Z mini game"
      style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, height: XYZ_PANEL_HEIGHT + bottomInset, paddingBottom: bottomInset,
        backgroundColor: 'rgba(11,16,32,0.92)', borderTopLeftRadius: 24, borderTopRightRadius: 24,
        borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 12, paddingTop: 8,
      }}>
      <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' }} />
      <Row gap={8} style={{ marginTop: 6, marginBottom: 10, paddingHorizontal: 4 }}>
        <Text variant="label" color="#fff" style={{ fontSize: 16 }}>X · Y · Z</Text>
        <Text variant="caption" color="rgba(255,255,255,0.5)">Free</Text>
        <View style={{ flex: 1 }} />
        <View accessibilityLiveRegion="polite" style={{ height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: timer.bg, justifyContent: 'center' }}>
          <Text variant="caption" color={timer.fg} style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{timer.label}</Text>
        </View>
        <RoundIcon label="?" a11y="Game rules" onPress={() => Alert.alert('How to play', XYZ_RULES)} />
        <RoundIcon label="✕" a11y="Close the game" onPress={onClose} />
      </Row>

      {!state ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          {error || offline ? (
            <Pressable onPress={() => void load()} accessibilityRole="button" style={{ padding: 12 }}>
              <Text variant="bodySmall" color="#fff" style={{ textAlign: 'center' }}>{offline ? "You're offline." : "Couldn't load the game."} Tap to try again.</Text>
            </Pressable>
          ) : <ActivityIndicator color="#fff" />}
        </View>
      ) : (
        <>
          <Row gap={6} style={{ alignItems: 'stretch' }}>
            {SEATS.map((s, i) => {
              const winner = allShown && state.winner === s;
              const loser = allShown && !!state.winner && state.winner !== s;
              const seatShown = Math.max(0, Math.min(3, shown - i * 3));
              const picked = myPick === s;
              return (
                <Pressable key={s} onPress={() => void pick(s)} disabled={!picking}
                  accessibilityRole="button" accessibilityState={{ selected: picked, disabled: !picking }}
                  accessibilityLabel={`${s}${picked ? ', your pick' : ''}, ${shares[s]} percent picked${seatShown === 3 && state.hands ? `, ${state.hands[i]}` : ''}${winner ? ', winner' : ''}`}
                  style={{
                    flex: 1, borderRadius: 14, padding: 8, gap: 6, opacity: loser ? 0.5 : 1,
                    backgroundColor: winner ? 'rgba(245,158,11,0.28)' : `${SEAT_COLOR[s]}1F`,
                    borderWidth: winner ? 2.5 : picked ? 2 : 1, borderColor: winner ? WIN : picked ? SEAT_COLOR[s] : 'rgba(255,255,255,0.1)',
                    ...(winner ? { shadowColor: WIN, shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: 8 } : null),
                  }}>
                  <Row gap={6}>
                    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: SEAT_COLOR[s], alignItems: 'center', justifyContent: 'center' }}>
                      <Text variant="caption" color="#fff" style={{ fontWeight: '800' }}>{s}</Text>
                    </View>
                    <Text variant="caption" color={winner ? WIN : '#fff'} numberOfLines={1} style={{ flex: 1, textAlign: 'right', fontWeight: '700', opacity: picked || winner ? 1 : 0.6 }}>
                      {winner ? 'WIN' : picked ? '✓ Your pick' : picking ? 'Tap' : ''}
                    </Text>
                  </Row>
                  <View>
                    <Row gap={3} style={{ justifyContent: 'center' }}>
                      {[0, 1, 2].map((k) => <PlayingCard key={k} card={state.cards ? state.cards[i * 3 + k] : null} shown={k < seatShown} glow={winner} />)}
                    </Row>
                    {seatShown === 3 && state.hands && (
                      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 2, alignItems: 'center' }}>
                        <View style={{ paddingHorizontal: 10, height: 20, borderRadius: 10, justifyContent: 'center', backgroundColor: winner ? WIN : 'rgba(17,24,39,0.9)', borderWidth: 1, borderColor: winner ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.25)' }}>
                          <Text variant="caption" color={winner ? '#1F1300' : '#fff'} style={{ fontSize: 11, fontWeight: '800' }}>{state.hands[i]}</Text>
                        </View>
                      </View>
                    )}
                  </View>
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                    <View style={{ width: `${shares[s]}%`, height: 5, backgroundColor: SEAT_COLOR[s] }} />
                  </View>
                  <Text variant="caption" color="rgba(255,255,255,0.55)" style={{ fontSize: 10, textAlign: 'center' }}>{shares[s]}%</Text>
                </Pressable>
              );
            })}
          </Row>

          <History history={allShown || picking ? state.history : state.history.filter((h) => h.round_no !== state.round_no)} />

          <View style={{ alignItems: 'center', marginTop: 8 }}>
            <View style={{ paddingHorizontal: 14, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.08)', justifyContent: 'center' }}>
              <Text variant="caption" color="#fff" numberOfLines={1} style={{ fontWeight: '700' }}>
                {allShown && state.winner
                  ? `${state.winner} wins · ${state.hands?.[SEATS.indexOf(state.winner)] ?? ''}${myPick ? (myPick === state.winner ? '  ·  You got it!' : '  ·  Not this time') : ''}`
                  : `🔥 ${state.me.streak}   ·   ⭐ ${state.me.points.toLocaleString()} pts${state.me.rank ? `   ·   #${state.me.rank}` : ''}`}
              </Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

function RoundIcon({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={8}
      style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="caption" color="#fff" style={{ fontWeight: '800' }}>{label}</Text>
    </Pressable>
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
    <Animated.View style={{ width: 30, height: 42, transform: [{ scaleX }] }}>
      {f ? (
        <View style={{ flex: 1, borderRadius: 5, backgroundColor: '#fff', padding: 3, justifyContent: 'space-between', borderWidth: glow ? 2 : 0, borderColor: WIN }}>
          <Text variant="caption" color={f.red ? '#E11D48' : '#111827'} style={{ fontSize: 11, lineHeight: 12, fontWeight: '800' }}>{f.rank}</Text>
          <Text variant="caption" color={f.red ? '#E11D48' : '#111827'} style={{ fontSize: 15, lineHeight: 17, textAlign: 'center' }}>{f.suit}</Text>
        </View>
      ) : (
        <LinearGradient colors={CARD_BACK} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={{ flex: 1, borderRadius: 5, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="caption" color="rgba(255,255,255,0.9)" style={{ fontWeight: '800' }}>Z</Text>
        </LinearGradient>
      )}
    </Animated.View>
  );
}

/** Last 10 results: one row each for X, Y and Z, newest on the right; the winner's cell shows the hand letter. */
function History({ history }: { history: XyzState['history'] }) {
  const last = history.slice(-10);
  return (
    <View accessibilityLabel={`Last results: ${last.map((h) => h.winner).join(', ') || 'none yet'}`}
      style={{ marginTop: 8, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.28)', paddingVertical: 6, paddingHorizontal: 8, gap: 4 }}>
      {SEATS.map((s) => (
        <Row key={s} gap={0}>
          <View style={{ width: 22, height: 17, borderRadius: 5, backgroundColor: `${SEAT_COLOR[s]}40`, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>
            <Text variant="caption" color={SEAT_COLOR[s]} style={{ fontSize: 10, fontWeight: '800' }}>{s}</Text>
          </View>
          {Array.from({ length: 10 }, (_, i) => {
            const h = last[i - (10 - last.length)];
            const won = h && h.winner === s;
            return (
              <View key={i} style={{ flex: 1, height: 17, alignItems: 'center', justifyContent: 'center' }}>
                {won ? (
                  <View style={{ minWidth: 22, height: 17, borderRadius: 9, backgroundColor: SEAT_COLOR[s], alignItems: 'center', justifyContent: 'center', borderWidth: i === 9 ? 1.5 : 0, borderColor: '#fff' }}>
                    <Text variant="caption" color="#fff" style={{ fontSize: 10, fontWeight: '800' }}>{handLetter(h.hand)}</Text>
                  </View>
                ) : <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)' }} />}
              </View>
            );
          })}
        </Row>
      ))}
    </View>
  );
}
