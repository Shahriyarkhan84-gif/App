import { useAuth } from '@clerk/clerk-expo';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { brand, hasFeature, units } from '@/lib/brand';
import { ChatPanel } from '@/components/ChatPanel';
import { GameCenterSheet } from '@/components/GameCenterSheet';
import { XYZ_PANEL_HEIGHT, XyzGame } from '@/components/XyzGame';
import { BigGiftBurst, GiftSheet, GiftToasts } from '@/components/GiftSheet';
import { BeautySheet, FilterPreview, useBeauty } from '@/components/BeautySheet';
import { ConnectionBadge, FaceCheck, HostDock, HostToolsCard, LivePausedCard, LiveStage, MicOffBanner, ViewerIds } from '@/components/LiveLazy';
import { useElapsed } from '@/lib/useElapsed';
import { LiveSticker, useLiveSticker } from '@/components/LiveSticker';
import { GuestRequestsSheet, useLiveGuest } from '@/components/LiveGuest';
import { FloatingHearts, JoinedLine, useLiveReactions } from '@/components/LiveReactions';
import { endBattleIfExpired, PkBattleBar, PkBattleStage, usePkBattleState } from '@/components/PkBattle';
import { PkInviteSheet } from '@/components/PkInviteSheet';
import { ProfileCard } from '@/components/ProfileCard';
import { ViewersSheet } from '@/components/ViewersSheet';
import { StateView, type ViewState } from '@/components/StateView';
import { Avatar, Button, compactNumber, Row, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { getLiveKitToken, rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useAsync, useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';
import { displayName, normalizeRooms, ROOM_SELECT, type Room } from '@/lib/types';
import { shareMessage } from '@/lib/share';

export default function HostLiveScreen() {
  const supabase = useSupabase();
  // Camera picked with Flip on the Go-live screen.
  const facing = useLocalSearchParams<{ facing?: string }>().facing === 'environment' ? 'environment' : 'user';
  const { userId } = useAuth();
  const track = useAnalytics();
  const insets = useSafeAreaInsets();
  const [viewers, setViewers] = useState<number | null>(null);
  // Diamonds from gifts that arrive while this screen is open; `earned` (loaded with the session)
  // holds what came before, so reopening after an app restart doesn't start from 0.
  // Keyed by the session's token: after Reconnect the session recounts every gift, so gifts counted
  // under the old token must not be added again.
  const [newCoins, setCoins] = useState<{ key: string | null; n: number }>({ key: null, n: 0 });
  const [cardUser, setCardUser] = useState<string | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewerIds, setViewerIds] = useState<string[]>([]);
  const [battleId, setBattleId] = useState<string | null | undefined>(undefined);
  const [ending, setEnding] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviting, setInviting] = useState<string | null>(null);
  const [guestsOpen, setGuestsOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  // X · Y · Z mini game, same as viewers have (owner, 19 Nov).
  const [gameOpen, setGameOpen] = useState(false);
  const [gameCenterOpen, setGameCenterOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [beautyOpen, setBeautyOpen] = useState(false);
  const beauty = useBeauty();
  const { profile: me } = useProfile();

  const offline = useOffline();
  const session = useAsync(async () => {
    const { data: room, error } = await supabase.from('rooms')
      .select('id,title,status,viewer_count,current_stream_id,current_battle_id').eq('host_id', userId!).single();
    if (error) throw error;
    if (room.status !== 'live') return { room, token: null, earned: 0, startedAt: null, pausedSeconds: 0 };
    // Diamonds already earned in this live (the screen may reopen after an app restart); new gifts
    // are added live below.
    const [token, gifts] = await Promise.all([
      getLiveKitToken(supabase, room.id, 'host'),
      room.current_stream_id
        ? supabase.from('gifts').select('host_share').eq('stream_id', room.current_stream_id).limit(10000)
        : Promise.resolve({ data: [] as { host_share: number }[] }),
    ]);
    const stream = room.current_stream_id
      ? (await supabase.from('streams').select('started_at,paused_seconds').eq('id', room.current_stream_id).maybeSingle()).data
      : null;
    const earned = (gifts.data ?? []).reduce((sum, g) => sum + Number(g.host_share), 0);
    const st = stream as { started_at?: string; paused_seconds?: number } | null;
    return { room, token, earned, startedAt: st?.started_at ?? null, pausedSeconds: st?.paused_seconds ?? 0 };
  }, [userId]);


  const roomId = session.data?.room.id;
  const liveGuest = useLiveGuest(roomId, userId);
  const sticker = useLiveSticker(roomId);
  // No-face rule: the face check pauses the live; the host resumes it. Opening this screen means
  // the host is here, so a pause left over from a crash is cleared.
  const [paused, setPaused] = useState(false);
  // The LIVE timer stops while paused (owner, 19 Nov): time paused in this screen, and since when.
  const [pausedMs, setPausedMs] = useState(0);
  const [pausedSince, setPausedSince] = useState<number | null>(null);
  // Only while the room is live: the server refuses it otherwise ("not_live", seen in the logs 7 Nov).
  const roomLive = session.data?.room.status === 'live';
  useEffect(() => {
    if (roomId && roomLive) void rpc(supabase, 'set_live_paused', { p_paused: false }).catch(() => {});
  }, [roomId, roomLive, supabase]);
  const pauseLive = useCallback(() => {
    setPaused(true);
    setPausedSince((p) => p ?? Date.now());
    void rpc(supabase, 'set_live_paused', { p_paused: true, p_reason: 'no_face' }).catch(() => {});
  }, [supabase]);
  const resumeLive = () => {
    setPaused(false);
    if (pausedSince) setPausedMs((ms) => ms + (Date.now() - pausedSince));
    setPausedSince(null);
    void rpc(supabase, 'set_live_paused', { p_paused: false }).catch(() => {});
  };
  // Set once the live is ending, so the summary opens once and Back no longer asks.
  const leaving = useRef(false);
  const endRef = useRef(endNow);
  useEffect(() => {
    endRef.current = endNow;
  });
  // Android Back (or any navigation away) would drop the broadcast while viewers still see "live":
  // ask whether to end it instead.
  const navigation = useNavigation();
  useEffect(() => navigation.addListener('beforeRemove', (e) => {
    if (leaving.current || !session.data?.token) return;
    e.preventDefault();
    Alert.alert('End your stream?', 'Leaving this screen ends your live.', [
      { text: 'Keep streaming', style: 'cancel' },
      { text: 'End', style: 'destructive', onPress: () => void endRef.current() },
    ]);
  }), [navigation, session.data?.token]);
  useRealtime('rooms', `id=eq.${roomId}`, (p) => {
    const next = p.new as { viewer_count: number; current_battle_id: string | null; status?: string; current_stream_id?: string | null };
    // Ended elsewhere (LiveKit room closed, or another device): go to the summary.
    if (next.status && next.status !== 'live') {
      if (leaving.current) return; // end() is already navigating
      leaving.current = true;
      const streamId = session.data?.room.current_stream_id;
      if (streamId) router.replace({ pathname: '/host/summary', params: { streamId } });
      else router.dismissTo('/create');
      return;
    }
    setViewers(next.viewer_count);
    setBattleId(next.current_battle_id);
  }, !!roomId);
  // Leaving the app ends the live on the server (owner, 19 Nov: the host's connection leaving ends it at
  // once). Coming back, the "ended" message may have been missed while away: check and show the summary.
  useEffect(() => {
    if (!roomId) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active' || leaving.current) return;
      void Promise.resolve(supabase.from('rooms').select('status').eq('id', roomId).maybeSingle()).then(({ data }) => {
        if (!data || data.status === 'live' || leaving.current) return;
        leaving.current = true;
        const streamId = session.data?.room.current_stream_id;
        if (streamId) router.replace({ pathname: '/host/summary', params: { streamId } });
        else router.dismissTo('/create');
      }).catch(() => {});
    });
    return () => sub.remove();
  }, [roomId, supabase, session.data?.room.current_stream_id]);
  useRealtime('gifts', `room_id=eq.${roomId}`, (p) => {
    if (p.eventType !== 'INSERT') return;
    const key = session.data?.token?.token ?? null;
    const add = Number((p.new as { host_share: number }).host_share);
    setCoins((prev) => ({ key, n: (prev.key === key ? prev.n : 0) + add }));
  }, !!roomId);

  // New followers since this live started (stats card), refreshed every 30 seconds.
  const startedAt = session.data?.startedAt ?? null;
  const [newFans, setNewFans] = useState(0);
  useEffect(() => {
    if (!startedAt || !userId) return;
    const load = () => void supabase.from('follows').select('follower_id', { count: 'exact', head: true })
      .eq('followee_id', userId).gte('created_at', startedAt)
      .then(({ count }) => { if (typeof count === 'number') setNewFans(count); });
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [startedAt, userId, supabase]);
  const elapsed = useElapsed(startedAt, (session.data?.pausedSeconds ?? 0) * 1000 + pausedMs, pausedSince);

  const coins = (session.data?.earned ?? 0) + (newCoins.key === (session.data?.token?.token ?? null) ? newCoins.n : 0);
  const reactions = useLiveReactions(roomId, null, false);
  // Auto welcome (owner, 20 Nov): when a viewer joins, the host's chat says "welcome~@Name".
  // Once per name per live, at most one every 3 s (chat allows 5 messages per 10 s).
  const welcomed = useRef<{ names: Set<string>; last: number }>({ names: new Set(), last: 0 });
  useEffect(() => {
    const name = reactions.joined?.name?.trim();
    const w = welcomed.current;
    if (!roomId || !name || w.names.has(name) || Date.now() - w.last < 3000) return;
    w.names.add(name);
    w.last = Date.now();
    rpc(supabase, 'send_chat_message', { p_room: roomId, p_body: `welcome~@${name}` }).catch(() => {});
  }, [reactions.joined, roomId, supabase]);
  const effectiveBattleId = battleId !== undefined ? battleId : (session.data?.room.current_battle_id ?? null);
  const { battle, opponentRoom, mySide, secondsLeft } = usePkBattleState(roomId, effectiveBattleId);
  // End an expired battle once per battle (not on every render).
  const endedBattle = useRef<string | null>(null);
  const endRetry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    // ceil() means 0 only once ends_at has passed; the time check keeps the guard from being
    // spent on a call endBattleIfExpired would skip.
    if (secondsLeft === 0 && battle?.ends_at && endedBattle.current !== battle.id && new Date(battle.ends_at).getTime() <= Date.now()) {
      endedBattle.current = battle.id;
      const attempt = (left: number) => void endBattleIfExpired(supabase, battle).then((ok) => {
        // A failed call (e.g. network) is retried a few times instead of leaving the battle live.
        if (!ok && left > 0) endRetry.current = setTimeout(() => attempt(left - 1), 3000);
      });
      attempt(3);
    }
  }, [secondsLeft, battle, supabase]);
  useEffect(() => () => clearTimeout(endRetry.current), []);

  const opponents = useFocusedAsync<Room[]>(async () => {
    if (!inviteOpen) return [];
    const { data, error } = await supabase.from('rooms').select(ROOM_SELECT)
      .eq('status', 'live').is('current_battle_id', null).neq('host_id', userId!).order('viewer_count', { ascending: false }).limit(60);
    if (error) throw error;
    return normalizeRooms(data);
  }, [inviteOpen]);

  const invite = async (targetRoomId: string) => {
    setInviting(targetRoomId);
    try {
      await rpc(supabase, 'invite_pk_battle', { p_target_room_id: targetRoomId });
      track('pk_battle_invited', { room_id: roomId!, target_room_id: targetRoomId });
      setInviteOpen(false);
    } catch (e) {
      Alert.alert('Could not invite', friendlyError(e));
    } finally {
      setInviting(null);
    }
  };

  const respond = async (accept: boolean) => {
    if (!battle) return;
    try {
      await rpc(supabase, 'respond_pk_battle', { p_battle_id: battle.id, p_accept: accept });
      track(accept ? 'pk_battle_accepted' : 'pk_battle_declined', { battle_id: battle.id });
    } catch (e) {
      Alert.alert('Could not respond', friendlyError(e));
    }
  };

  const endBattle = async () => {
    if (!battle) return;
    try {
      await rpc(supabase, 'end_pk_battle', { p_battle_id: battle.id });
      track('pk_battle_ended', { battle_id: battle.id });
    } catch (e) {
      Alert.alert('Could not end battle', friendlyError(e));
    }
  };

  const shareRoom = () => {
    if (!roomId) return;
    // https links are tappable in WhatsApp; zynalive.com/live/<id> opens the app or the web player.
    void shareMessage(`I'm live on ${brand.name}: ${brand.website}/live/${roomId}`);
    track('room_shared', { room_id: roomId });
  };

  async function endNow() {
    setEnding(true);
    leaving.current = true;
    try {
      await rpc(supabase, 'end_live');
      track('live_ended', { room_id: roomId! });
      const streamId = session.data?.room.current_stream_id;
      if (streamId) router.replace({ pathname: '/host/summary', params: { streamId } });
      else router.dismissTo('/create');
    } catch (e) {
      leaving.current = false;
      Alert.alert('Could not end stream', friendlyError(e));
      setEnding(false);
    }
  }
  const end = () =>
    Alert.alert('End your stream?', undefined, [
      { text: 'Keep streaming', style: 'cancel' },
      { text: 'End', style: 'destructive', onPress: () => void endNow() },
    ]);

  // Stable per token: inline callbacks would make LiveKit reconnect (and re-alert) on every
  // re-render. One alert per token; a dropped connection shows Reconnect (and End stays reachable).
  const stageToken = session.data?.token?.token ?? null;
  const reloadSession = session.reload;
  const [dropped, setDropped] = useState<string | null>(null);
  const alerted = useRef<string | null>(null);
  const onStageDisconnected = useCallback(() => setDropped(stageToken), [stageToken]);
  const onStageError = useCallback((e: Error) => {
    if (alerted.current === stageToken) return;
    alerted.current = stageToken;
    Alert.alert('Camera or connection problem', friendlyError(e), [
      { text: 'OK', style: 'cancel' },
      { text: 'Reconnect', onPress: () => reloadSession() },
    ]);
  }, [stageToken, reloadSession]);

  let state: ViewState = { kind: 'success' };
  if (session.error) state = { kind: 'error', error: session.error, onRetry: session.reload };
  else if (dropped && dropped === stageToken) state = { kind: 'error', error: new Error('connection_lost'), onRetry: () => { setDropped(null); session.reload(); } };
  else if (!session.data) state = { kind: 'loading' };
  else if (!session.data.token) state = { kind: 'empty', title: "You're not live", action: { title: 'Back', onPress: () => (router.canGoBack() ? router.back() : router.dismissTo('/create')) } };
  // No connection: say so (and retry) instead of a spinner or a generic error.
  if (offline && (state.kind === 'loading' || state.kind === 'error')) state = { kind: 'offline', onRetry: () => { setDropped(null); session.reload(); } };

  const iAmChallenger = battle?.status === 'invited' && mySide === 'a';
  const iAmChallenged = battle?.status === 'invited' && mySide === 'b';
  const battleLive = battle?.status === 'live' && !!opponentRoom;

  // Figma "Merged" host: host pill with the live time, viewers, end (power); the stats card; the
  // mic reminder. `inRoom` is true inside the LiveKit room, where the connection badge and mic
  // reminder can read it.
  const viewerCount = viewers ?? session.data?.room.viewer_count ?? 0;
  const topBar = (inRoom: boolean) => session.data && (
    <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, gap: 10 }}>
      <Row gap={8}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 4, paddingRight: 14, borderRadius: 24, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, flexShrink: 1 }}>
          <Avatar uri={me?.avatar_url} name={displayName(me)} size={36} />
          <View style={{ flexShrink: 1 }}>
            <Text variant="label" color={c.text} numberOfLines={1} style={{ fontSize: 13 }}>{displayName(me)}</Text>
            <Row gap={4}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#F43F5E' }} />
              <Text variant="caption" color="#93C5FD" style={{ fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] }}>LIVE {elapsed}</Text>
            </Row>
          </View>
        </View>
        {inRoom && <ConnectionBadge />}
        <View style={{ flex: 1 }} />
        {/* Tap the viewer count for the viewers list (Figma "Host live · viewers list", A, 7 Nov). */}
        <Pressable onPress={() => setViewersOpen(true)} accessibilityRole="button" accessibilityLabel={`${viewerCount} watching. Show viewers`} hitSlop={6}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 30, borderRadius: 999, backgroundColor: 'rgba(5,11,20,0.55)' }}>
          <Ionicons name="eye-outline" size={14} color={c.text} />
          <Text variant="label" color={c.text} style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>{compactNumber(viewerCount)}</Text>
          <Ionicons name="chevron-forward" size={12} color={c.textMuted} />
        </Pressable>
        <Pressable onPress={end} disabled={ending} accessibilityRole="button" accessibilityLabel="End live" hitSlop={6}
          style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
          <Ionicons name="power" size={18} color="#FB7185" />
        </Pressable>
      </Row>
      <View accessible accessibilityLabel={`${units(coins, 'earn')} this live, ${newFans} new fans, live for ${elapsed}`}
        style={{ flexDirection: 'row', paddingVertical: 10, borderRadius: 20, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
        {[[compactNumber(coins), 'Beans', '#FDE68A'], [`+${newFans}`, 'New fans', '#7DD3FC'], [elapsed, 'Live time', '#93C5FD']].map(([v, l, col]) => (
          <View key={l} style={{ flex: 1, alignItems: 'center' }}>
            <Text variant="h3" color={col} style={{ fontSize: 17, fontVariant: ['tabular-nums'] }}>{v}</Text>
            <Text variant="caption" color={c.textMuted} style={{ fontSize: 11 }}>{l}</Text>
          </View>
        ))}
      </View>
      {battleLive && <Row><Button title="End battle" size="sm" variant="secondary" onPress={endBattle} /></Row>}
      {inRoom && <MicOffBanner />}
    </View>
  );

  // Figma "Host dock": PK, Mic and the Tools button at the bottom right; the Tools card opens
  // above it. Both read the LiveKit room, so they render inside <LiveStage>.
  const DOCK_H = 58;
  const controls = (bottom: number, right: number) => (
    <>
      <HostToolsCard visible={toolsOpen} onClose={() => setToolsOpen(false)} roomId={roomId!} sticker={sticker} onShare={shareRoom}
        onBeauty={() => setBeautyOpen(true)} beautyOn={beauty.active} onGuests={() => setGuestsOpen(true)} guestRequests={liveGuest.requests.length}
        bottom={bottom + DOCK_H + 12} />
      <View style={{ position: 'absolute', right, bottom }}>
        <HostDock onPk={!battle && hasFeature('pkBattles') ? () => setInviteOpen(true) : undefined}
          onGames={() => { setToolsOpen(false); setGameCenterOpen(true); track('game_center_opened', { room_id: roomId }); }}
          onGift={battleLive ? () => { setToolsOpen(false); setGiftOpen(true); } : undefined} toolsOpen={toolsOpen} onTools={() => setToolsOpen((o) => !o)} />
      </View>
    </>
  );
  // Chat above the dock; the host has no message box (joins are welcomed automatically; more in Tools → Newcomers).
  const chatBlock = (style: object) => roomId && (
    <View style={[{ position: 'absolute', left: 12, right: 12, gap: 10 }, style]}>
      <GiftToasts roomId={roomId} />
      <JoinedLine joined={reactions.joined} />
      <ChatPanel roomId={roomId} hostId={userId!} isHost canModerate onUserPress={setCardUser} hideInput listMaxHeight={240} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar style="light" />
      <StateView state={state}>
        {session.data?.token && roomId && (
          <>
            {battleLive ? (
              <>
                <PkBattleStage
                  mySide={mySide}
                  myStage={
                    <LiveStage key={session.data.token.token} token={session.data.token.token} url={session.data.token.url} role="host" facing={facing} onError={onStageError} onDisconnected={onStageDisconnected}>
                      <FilterPreview settings={beauty.settings} />
                      <ViewerIds onChange={setViewerIds} />
                      <LiveSticker sticker={sticker} top={8} />
                      {controls(8, 8)}
                    </LiveStage>
                  }
                  opponentRoom={opponentRoom!}
                  mySideLabel="You"
                  opponentSideLabel={displayName(opponentRoom!.host)}
                />
                <PkBattleBar battle={battle!} mySide={mySide} secondsLeft={secondsLeft} timerBelow={false} />
                {topBar(false)}
              </>
            ) : (
              <LiveStage key={session.data.token.token} token={session.data.token.token} url={session.data.token.url} role="host" hostId={userId!} facing={facing} onError={onStageError} onDisconnected={onStageDisconnected}>
                {/* Inside the LiveKit room: these read the host's own mic, camera and connection. */}
                <FilterPreview settings={beauty.settings} />
                <ViewerIds onChange={setViewerIds} />
                {topBar(true)}
                <LiveSticker sticker={sticker} top={insets.top + 150} />
                {chatBlock({ bottom: gameOpen ? XYZ_PANEL_HEIGHT + insets.bottom + 8 : insets.bottom + 12 + DOCK_H + 10 })}
                {!gameOpen && controls(insets.bottom + 12, 12)}
                {gameOpen && <XyzGame bottomInset={insets.bottom} onClose={() => setGameOpen(false)} />}
                <FaceCheck paused={paused} onPause={pauseLive} />
                {paused && <LivePausedCard onResume={resumeLive} />}
              </LiveStage>
            )}

            {iAmChallenger && (
              <View style={{ position: 'absolute', top: insets.top + 104, left: 12, right: 12, backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 16, padding: 14, gap: 8 }}>
                <Text variant="label" color={c.text}>Waiting for {displayName(opponentRoom?.host)} to respond…</Text>
                <Button title="Cancel invite" variant="secondary" size="sm" onPress={() => respond(false)} />
              </View>
            )}
            {iAmChallenged && (
              <View style={{ position: 'absolute', top: insets.top + 104, left: 12, right: 12, backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 16, padding: 14, gap: 10 }}>
                <Row gap={10}>
                  <Avatar uri={opponentRoom?.host?.avatar_url} name={displayName(opponentRoom?.host)} size={36} />
                  <Text variant="label" color={c.text} style={{ flex: 1 }}>{displayName(opponentRoom?.host)} wants to PK battle</Text>
                </Row>
                <Row gap={10}>
                  <Button title="Decline" variant="secondary" size="sm" onPress={() => respond(false)} style={{ flex: 1 }} />
                  <Button title="Accept" variant="gold" size="sm" onPress={() => respond(true)} style={{ flex: 1 }} />
                </Row>
              </View>
            )}

            <FloatingHearts hearts={reactions.hearts} onDone={reactions.removeHeart} bottom={insets.bottom + 90} />
            {battleLive && chatBlock({ bottom: insets.bottom + 12 })}
            <BeautySheet visible={beautyOpen} onClose={() => setBeautyOpen(false)} beauty={beauty} />
            {/* During a PK the host can gift the opponent; the gift goes to the opponent's room like a viewer's would. */}
            {battleLive && (
              <GiftSheet roomId={opponentRoom!.id} visible={giftOpen} onClose={() => setGiftOpen(false)} hostTag="Opponent"
                host={{ name: displayName(opponentRoom!.host), avatar: opponentRoom!.host?.avatar_url }} />
            )}
            <GameCenterSheet visible={gameCenterOpen} onClose={() => setGameCenterOpen(false)}
              onPlayXyz={() => { setGameCenterOpen(false); setGameOpen(true); track('xyz_opened', { room_id: roomId! }); }} />
            <ViewersSheet visible={viewersOpen} ids={viewerIds} onClose={() => setViewersOpen(false)} onUserPress={(id) => { setViewersOpen(false); setCardUser(id); }} />
            <ProfileCard userId={cardUser} roomId={roomId} hostId={userId!} canModerate isHost onClose={() => setCardUser(null)} />
          </>
        )}
      </StateView>
      <BigGiftBurst />
      {state.kind === 'error' && (
        // A live that can't connect must still be endable, or the room stays "live" for viewers.
        <View style={{ position: 'absolute', left: 24, right: 24, bottom: insets.bottom + 24 }}>
          <Button title="End live" variant="danger" onPress={end} loading={ending} />
        </View>
      )}

      {roomId && (
        <GuestRequestsSheet roomId={roomId} visible={guestsOpen} onClose={() => setGuestsOpen(false)}
          guest={liveGuest.guest} requests={liveGuest.requests} onChange={liveGuest.reload} />
      )}
      <PkInviteSheet visible={inviteOpen} onClose={() => setInviteOpen(false)} rooms={opponents.data ?? []} loading={opponents.loading}
        inviting={inviting} onInvite={(id) => void invite(id)} myRoomId={roomId} />
    </View>
  );
}
