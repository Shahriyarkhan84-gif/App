import { useAuth } from '@clerk/clerk-expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { brand, units } from '@/lib/brand';
import { ChatPanel } from '@/components/ChatPanel';
import { BigGiftBurst, GiftSheet, GiftToasts } from '@/components/GiftSheet';
import { useLiveGuest } from '@/components/LiveGuest';
import { LiveSticker, useLiveSticker } from '@/components/LiveSticker';
import { LiveStage } from '@/components/LiveLazy';
import { FloatingHearts, JoinedLine, useLiveReactions } from '@/components/LiveReactions';
import { ProfileCard } from '@/components/ProfileCard';
import { PkBattleBar, PkBattleStage, usePkBattleState } from '@/components/PkBattle';
import { SimilarLives } from '@/components/SimilarLives';
import { StateView, type ViewState } from '@/components/StateView';
import { GameCenterSheet } from '@/components/GameCenterSheet';
import { XYZ_PANEL_HEIGHT, XyzGame } from '@/components/XyzGame';
import { FramedAvatar } from '@/components/FramedAvatar';
import { Avatar, Button, Coin, compactNumber, LiveBadge, Row, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { getLiveKitToken, rpc } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { useAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';
import { displayName, normalizeRoom, ROOM_SELECT, type Room } from '@/lib/types';
import { shareMessage } from '@/lib/share';
import { classifyGesture, pickNextRoom } from '@/lib/liveGestures';

type Gifter = { user_id: string; display_name: string | null; username: string | null; avatar_url: string | null; coins: number };

export default function LiveRoomScreen() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const supabase = useSupabase();
  const { userId } = useAuth();
  const track = useAnalytics();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const [giftOpen, setGiftOpen] = useState(false);
  const [following, setFollowing] = useState<boolean | null>(null);
  const [live, setLive] = useState<Partial<Room>>({});
  const [cardUser, setCardUser] = useState<string | null>(null);
  const { profile: me } = useProfile();

  // One round trip for what the screen needs; the follow state and the LiveKit token load alongside
  // (each extra sequential request costs ~0.5 s from Pakistan to the us-east-1 server).
  const room = useAsync(async () => {
    const [res, admin] = await Promise.all([
      supabase.from('rooms').select(ROOM_SELECT).eq('id', roomId).single(),
      supabase.from('room_admins').select('user_id').eq('room_id', roomId).eq('user_id', userId!).maybeSingle(),
    ]);
    if (res.error) throw res.error;
    const r = normalizeRoom(res.data as never);
    // Party rooms have their own screen (seats).
    if (r.mode === 'voice' || r.mode === 'video') router.replace({ pathname: '/party/[roomId]', params: { roomId } });
    return { room: r, isRoomAdmin: !!admin.data };
  }, [roomId, userId]);
  const hostId = room.data?.room.host_id;
  const followRow = useAsync(async () => {
    if (!hostId) return false;
    const { data } = await supabase.from('follows').select('followee_id').eq('follower_id', userId!).eq('followee_id', hostId).maybeSingle();
    return !!data;
  }, [hostId, userId]);

  // Your own room opens the host screen: a viewer connection with your identity would kick your broadcast.
  const ownRoom = !!room.data && room.data.room.host_id === userId;
  useEffect(() => {
    if (ownRoom) router.replace('/host/live');
  }, [ownRoom]);

  // Status from realtime wins over the first fetch, so a host going live again reconnects viewers.
  // The token is requested at once (in parallel with the room); the server refuses it if the room
  // isn't live, and it's only used once the room is loaded and isn't your own.
  const liveStatus = live.status ?? room.data?.room.status;
  const mayBeLive = liveStatus === undefined || liveStatus === 'live';
  // Brought on as the host's guest: a guest token (camera + mic); back to a viewer token when it ends.
  const liveGuest = useLiveGuest(room.data && !ownRoom ? roomId : undefined, userId);
  const stageRole = liveGuest.isGuest ? 'guest' : 'viewer';
  const sticker = useLiveSticker(room.data && !ownRoom ? roomId : undefined);
  const token = useAsync(async () => {
    if (!mayBeLive) return null;
    return getLiveKitToken(supabase, roomId, stageRole);
  }, [roomId, mayBeLive, stageRole]);
  // Tell the guest they're on; leaving the screen gives the spot (or the request) back.
  const wasGuest = useRef(false);
  useEffect(() => {
    if (liveGuest.isGuest && !wasGuest.current) {
      Alert.alert("You're on!", liveGuest.guestVideo
        ? 'Your camera and mic are live with the host. Leave any time from the menu.'
        : 'Your mic is live with the host. Leave any time from the menu.');
    }
    wasGuest.current = liveGuest.isGuest;
  }, [liveGuest.isGuest, liveGuest.guestVideo]);
  // The host (or a room admin) invited me to join by voice or video: ask, and only join on yes.
  const invite = useAsync(async () => {
    if (!userId || !room.data || ownRoom) return null;
    const { data } = await supabase.from('seat_invites').select('video,created_at').eq('room_id', roomId).eq('user_id', userId).maybeSingle();
    return (data ?? null) as { video: boolean; created_at: string } | null;
  }, [roomId, userId, !!room.data, ownRoom]);
  const reloadInvite = invite.reload;
  useRealtime('seat_invites', userId ? `user_id=eq.${userId}` : undefined, () => reloadInvite(), !!userId && !ownRoom);
  const askedInvite = useRef<string | null>(null);
  useEffect(() => {
    const inv = invite.data;
    if (!inv || liveGuest.isGuest || askedInvite.current === inv.created_at) return;
    if (Date.now() - new Date(inv.created_at).getTime() > 2 * 60_000) return;
    askedInvite.current = inv.created_at;
    const respond = async (accept: boolean) => {
      try {
        await rpc(supabase, 'respond_seat_invite', { p_room: roomId, p_accept: accept });
      } catch (e) {
        if (accept) Alert.alert("Couldn't join", friendlyError(e));
      }
      liveGuest.reload();
    };
    const host = room.data ? displayName(room.data.room.host) : 'The host';
    Alert.alert('Join the live?', `${host} invited you to join by ${inv.video ? 'video (camera and mic)' : 'voice (mic only)'}.`, [
      { text: 'Not now', style: 'cancel', onPress: () => void respond(false) },
      { text: 'Join', onPress: () => void respond(true) },
    ]);
  }, [invite.data, liveGuest, room.data, roomId, supabase]);
  const holdsSpot = useRef(false);
  useEffect(() => {
    holdsSpot.current = liveGuest.isGuest || liveGuest.requested;
  }, [liveGuest.isGuest, liveGuest.requested]);
  useEffect(() => () => {
    if (holdsSpot.current) void rpc(supabase, 'leave_seat', { p_room: roomId }).catch(() => {});
  }, [supabase, roomId]);
  const guestAction = async (fn: 'request_seat' | 'leave_seat') => {
    try {
      await rpc(supabase, fn, { p_room: roomId });
      if (fn === 'request_seat') Alert.alert('Request sent', 'The host will see it. You go on with camera and mic if they accept.');
    } catch (e) {
      Alert.alert(fn === 'request_seat' ? "Couldn't send the request" : "Couldn't leave", friendlyError(e));
    }
    liveGuest.reload();
  };
  // The token says the room isn't live (we missed the end event): refresh the room → "ended" screen.
  const tokenCode = token.error ? errorCode(token.error) : null;
  const reloadRoom = room.reload;
  const reloadGuest = liveGuest.reload;
  useEffect(() => {
    if (tokenCode === 'room_not_live') reloadRoom();
    // Taken off the guest spot just as the token was asked for: fall back to watching.
    if (tokenCode === 'not_seated') reloadGuest();
  }, [tokenCode, reloadRoom, reloadGuest]);
  // Removed or blocked by the host while watching: show it and drop the connection.
  const [removed, setRemoved] = useState(false);
  useRealtime('room_bans', userId ? `user_id=eq.${userId}` : undefined, (p) => {
    const b = p.new as { room_id?: string; kind?: string; expires_at?: string | null };
    if (b.room_id === roomId && (b.kind === 'kick' || b.kind === 'block') && (!b.expires_at || new Date(b.expires_at) > new Date())) setRemoved(true);
  }, !!userId);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // Stable per token: inline callbacks would make LiveKit reconnect on every re-render (each
  // viewer-count update). A failed or dropped connection shows a Reconnect state instead.
  const [dropped, setDropped] = useState<string | null>(null);
  const stageToken = token.data?.token ?? null;
  const onStageDisconnected = useCallback(() => setDropped(stageToken), [stageToken]);
  const onStageError = useCallback(() => setDropped(stageToken), [stageToken]);
  const reconnect = () => { setDropped(null); room.reload(); token.reload(); };

  useEffect(() => {
    if (token.data) track('room_joined', { room_id: roomId });
  }, [token.data, roomId, track]);

  // Viewer count + end-of-stream in real time.
  useRealtime('rooms', `id=eq.${roomId}`, (p) => setLive(p.new as Partial<Room>));

  // Paused by the no-face rule: a separate read so a server without the column still works.
  const pausedAtOpen = useAsync(async () => {
    const { data, error } = await supabase.from('rooms').select('host_paused').eq('id', roomId).maybeSingle();
    return !error && !!(data as { host_paused?: boolean } | null)?.host_paused;
  }, [roomId]);
  const r = room.data ? { ...room.data.room, ...live } : null;
  const hostPaused = live.host_paused ?? pausedAtOpen.data ?? false;
  const isFollowing = following ?? followRow.data ?? false;
  const { battle, opponentRoom, mySide, secondsLeft } = usePkBattleState(r?.id, r?.current_battle_id);
  const battleLive = battle?.status === 'live' && !!opponentRoom;
  const { height: windowHeight } = useWindowDimensions();
  const [menuOpen, setMenuOpen] = useState(false);
  // X · Y · Z mini game panel (real diamonds, owner 19 Nov 2026).
  const [gameOpen, setGameOpen] = useState(false);
  const [gameCenterOpen, setGameCenterOpen] = useState(false);
  // Clean view (Figma "Viewer live room · C", picked 6 Nov 2026): tap the video to hide/show the controls.
  const [controlsHidden, setControlsHidden] = useState(false);
  const [hintVisible, setHintVisible] = useState(true);
  const gamesSeen = useGamesSeen();

  // Coins the host has received this live and today's top 3 gifters (with their frames). Gifts
  // refresh them, at most once every 2 s however fast gifts arrive.
  const [giftTick, setGiftTick] = useState(0);
  const giftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtime('gifts', `room_id=eq.${roomId}`, () => {
    if (giftTimer.current) return;
    giftTimer.current = setTimeout(() => { giftTimer.current = null; setGiftTick((t) => t + 1); }, 2000);
  });
  useEffect(() => () => { if (giftTimer.current) clearTimeout(giftTimer.current); }, []);
  const hostIdForExtras = r?.host_id;
  const streamId = r?.current_stream_id ?? null;
  const extras = useAsync(async () => {
    if (!hostIdForExtras) return null;
    const [stream, top] = await Promise.all([
      streamId ? supabase.from('streams').select('gift_coins').eq('id', streamId).maybeSingle() : Promise.resolve({ data: null }),
      supabase.rpc('host_contributions', { p_host: hostIdForExtras, p_period: 'day' }),
    ]);
    const list = ((top.data ?? []) as Gifter[]).slice(0, 3);
    let frames: Record<string, string | null> = {};
    if (list.length) {
      // Frames are optional decoration: a failed lookup just shows plain photos.
      const { data, error } = await supabase.from('profiles').select('id,active_frame_id').in('id', list.map((g) => g.user_id));
      if (!error) frames = Object.fromEntries(((data ?? []) as { id: string; active_frame_id: string | null }[]).map((p) => [p.id, p.active_frame_id]));
    }
    return {
      coins: Number((stream.data as { gift_coins?: number } | null)?.gift_coins ?? 0),
      gifters: list.map((g) => ({ ...g, frame: frames[g.user_id] ?? null })),
    };
  }, [hostIdForExtras, streamId, giftTick]);

  const followBusy = useRef(false);
  const toggleFollow = async () => {
    if (!r || followBusy.current) return;
    followBusy.current = true;
    const next = !isFollowing;
    setFollowing(next);
    const { error } = next
      ? await supabase.from('follows').insert({ followee_id: r.host_id })
      : await supabase.from('follows').delete().eq('follower_id', userId!).eq('followee_id', r.host_id);
    followBusy.current = false;
    if (error) {
      setFollowing(!next);
      Alert.alert(next ? "Couldn't follow" : "Couldn't unfollow", friendlyError(error));
    } else track('follow_toggled', { user_id: r.host_id, following: next });
  };

  const shareRoom = () => {
    // https links are tappable in WhatsApp; zynalive.com/live/<id> opens the app or the web player.
    void shareMessage(`Watch ${displayName(r?.host)} live on ${brand.name}: ${brand.website}/live/${roomId}`);
    track('room_shared', { room_id: roomId });
  };

  const reportRoom = () =>
    Alert.alert('Report this stream?', 'Our moderators will review it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        style: 'destructive',
        onPress: async () => {
          try {
            await rpc(supabase, 'report_content', { p_target_type: 'room', p_target_id: roomId, p_reason: 'Reported from live room' });
            track('report_submitted', { target_type: 'room' });
          } catch (e) {
            Alert.alert('Report failed', friendlyError(e));
          }
        },
      },
    ]);

  let state: ViewState = { kind: 'success' };
  if (!r) state = offline ? { kind: 'offline', onRetry: room.reload } : room.error ? { kind: 'error', error: room.error, onRetry: room.reload } : { kind: 'loading' };
  else if (ownRoom) state = { kind: 'loading' };
  else if (removed) state = { kind: 'disabled', title: "You can't join this room", body: 'The host removed you from this live.' };
  else if (r.status !== 'live') state = {
    kind: 'empty', title: 'This stream has ended', body: `Follow ${displayName(r.host)} to know when they're live next.`,
    action: { title: 'View profile', onPress: () => router.replace({ pathname: '/user/[id]', params: { id: r.host_id } }) },
    footer: <SimilarLives roomId={r.id} title={r.title} category={r.category} heading="Watch something similar" />,
  };
  else if (token.error) state = errorCode(token.error) === 'banned_from_room' || errorCode(token.error) === 'account_restricted'
    ? { kind: 'disabled', title: "You can't join this room", body: friendlyError(token.error) }
    : { kind: 'error', error: token.error, onRetry: token.reload };
  else if (!token.data) state = { kind: 'loading' };
  else if (dropped && dropped === stageToken) state = { kind: 'error', error: new Error('connection_lost'), onRetry: reconnect };

  // Likes and "X joined" lines (display only). Your own join is announced once you're watching.
  const watching = state.kind === 'success' && !!r;
  const reactions = useLiveReactions(watching ? roomId : undefined, me ? displayName(me) : null, true);

  const viewers = r?.viewer_count ?? 0;
  const coins = extras.data?.coins ?? 0;
  const gifters = extras.data?.gifters ?? [];

  // Bigo-style top bar: host pill (photo, name, coins this stream, + to follow), today's top 3
  // gifters in their frames, viewer count, close.
  const topBar = r && (
    <Row gap={8} style={{ paddingHorizontal: 12 }}>
      <Row gap={8} style={{ backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 26, padding: 4, paddingRight: isFollowing || r.host_id === userId ? 14 : 4, flexShrink: 1 }}>
        <Pressable onPress={() => setCardUser(r.host_id)} accessibilityRole="button" accessibilityLabel={`${displayName(r.host)} profile, ${units(coins)} this live`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <Avatar uri={r.host?.avatar_url} name={displayName(r.host)} size={40} />
          <View style={{ flexShrink: 1 }}>
            <Text variant="label" color={c.text} numberOfLines={1} style={{ maxWidth: 120 }}>{displayName(r.host)}</Text>
            <Row gap={4}>
              <Coin size={12} />
              <Text variant="caption" color={c.primary} style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{coins.toLocaleString()}</Text>
            </Row>
          </View>
        </Pressable>
        {r.host_id !== userId && !isFollowing && (
          <Pressable onPress={toggleFollow} accessibilityRole="button" accessibilityLabel={`Follow ${displayName(r.host)}`} hitSlop={6}>
            <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Ionicons name="add" size={16} color="#fff" />
              <Text variant="caption" color="#fff" style={{ fontWeight: '800' }}>Follow</Text>
            </LinearGradient>
          </Pressable>
        )}
      </Row>
      <View style={{ flex: 1 }} />
      {/* Clean view keeps the top bar to host · Follow · viewers · close; top gifters stay in PK. */}
      {battleLive && <Row gap={2}>
        {gifters.map((g, i) => (
          <Pressable key={g.user_id} onPress={() => setCardUser(g.user_id)} onLongPress={() => router.push({ pathname: '/contributions/[id]', params: { id: r.host_id } })} accessibilityRole="button" accessibilityLabel={`Top gifter ${i + 1}: ${g.display_name ?? g.username ?? ''}`}>
            <FramedAvatar uri={g.avatar_url} name={g.display_name ?? g.username} size={30} frameId={g.frame} ring={RANK_RINGS[i]} />
          </Pressable>
        ))}
      </Row>}
      <View accessibilityLabel={`${viewers} watching`} style={{ height: 32, paddingHorizontal: 10, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.5)', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons name="eye-outline" size={14} color={c.text} />
        <Text variant="label" color={c.text} style={{ fontSize: 13, fontVariant: ['tabular-nums'] }}>{compactNumber(viewers)}</Text>
      </View>
      <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Leave live room" hitSlop={8} style={{ width: 38, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="close" size={30} color={c.text} />
      </Pressable>
    </Row>
  );

  const chat = r && (
    <ChatPanel
      roomId={roomId}
      hostId={r.host_id}
      isHost={false}
      canModerate={!!room.data?.isRoomAdmin}
      placeholder="Say Hi…"
      fill={battleLive}
      onUserPress={setCardUser}
      // Clean view: one floating bar under the chat (Say hi · Like · Games · More · Gift); Share and
      // Join are in More. PK uses the same bar without Games.
      actions={(
        <>
          <Pressable onPress={reactions.like} accessibilityRole="button" accessibilityLabel="Send a heart" style={[roundButton('rgba(0,0,0,0.45)'), { borderWidth: 1, borderColor: c.glassEdge }]}>
            <Ionicons name="heart" size={22} color="#FF8FA8" />
          </Pressable>
          {!battleLive && (
            <Pressable onPress={() => { setGameCenterOpen(true); gamesSeen.markSeen(); track('game_center_opened', { room_id: roomId }); }} accessibilityRole="button" accessibilityLabel="Games"
              style={[roundButton('rgba(0,0,0,0.45)'), { borderWidth: 1, borderColor: c.glassEdge }]}>
              <Ionicons name="game-controller-outline" size={22} color={c.text} />
              {!gamesSeen.seen && <View style={{ position: 'absolute', top: 2, right: 2, width: 10, height: 10, borderRadius: 5, backgroundColor: '#F43F5E', borderWidth: 1.5, borderColor: '#fff' }} />}
            </Pressable>
          )}
          <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="More: share, join, message, report" style={[roundButton('rgba(0,0,0,0.45)'), { borderWidth: 1, borderColor: c.glassEdge }]}>
            <Ionicons name="ellipsis-horizontal" size={22} color={c.text} />
          </Pressable>
          {/* Gift: a coral gradient circle (Figma B, 16 Dec 2026; was the 3D present, G3, 21 Nov). */}
          <Pressable onPress={() => setGiftOpen(true)} accessibilityRole="button" accessibilityLabel="Send a gift" style={{ width: 46, height: 46, borderRadius: 23, overflow: 'hidden' }}>
            <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="gift" size={22} color={c.primaryText} />
            </LinearGradient>
          </Pressable>
        </>
      )}
    />
  );

  // Tap = hide/show the controls; swipe up = the next live (most-watched first, skipping ones seen in this run).
  const seenRooms = useRef<string[]>([]);
  const goNext = async () => {
    const { data: rooms } = await supabase.from('rooms').select('id').eq('status', 'live').order('viewer_count', { ascending: false }).limit(30);
    const next = pickNextRoom((rooms ?? []) as { id: string }[], roomId, seenRooms.current);
    if (!next) return Alert.alert('No other lives right now', 'Check back soon.');
    seenRooms.current = [...seenRooms.current, roomId].slice(-30);
    track('live_swiped_next', { room_id: roomId });
    router.replace({ pathname: '/live/[roomId]', params: { roomId: next } });
  };
  // Where a touch on the video started (for the swipe-up check; read only in touch handlers).
  const touchStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const toggleControls = () => { setControlsHidden((h) => !h); setHintVisible(false); };
  useEffect(() => {
    const t = setTimeout(() => setHintVisible(false), 4000);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar style="light" />
      <StateView state={state}>
        {r && token.data && (
          battleLive ? (
            // PK: top bar, score bar, the two videos side by side, chat underneath on black.
            <View style={{ flex: 1, paddingTop: insets.top + 6 }}>
              {topBar}
              <View style={{ marginTop: 14, zIndex: 2 }}>
                <PkBattleBar battle={battle!} mySide={mySide} secondsLeft={secondsLeft} />
              </View>
              <PkBattleStage
                height={Math.round(windowHeight * 0.42)}
                mySide={mySide}
                myStage={<LiveStage token={token.data.token} url={token.data.url} role={stageRole} guestVideo={liveGuest.guestVideo} hostId={r.host_id} onError={onStageError} onDisconnected={onStageDisconnected} />}
                opponentRoom={opponentRoom!}
                mySideLabel={displayName(r.host)}
                opponentSideLabel={displayName(opponentRoom!.host)}
              />
              <View style={{ flex: 1, paddingHorizontal: 12, paddingTop: 10, paddingBottom: insets.bottom + 10, gap: 8 }}>
                <GiftToasts roomId={roomId} />
                <JoinedLine joined={reactions.joined} />
                {chat}
              </View>
            </View>
          ) : (
            <>
              <LiveStage token={token.data.token} url={token.data.url} role={stageRole} guestVideo={liveGuest.guestVideo} hostId={r.host_id} onError={onStageError} onDisconnected={onStageDisconnected} />
              {/* Gesture layer over the video: tap = hide/show controls, swipe up = next live. */}
              <Pressable onPress={toggleControls} accessibilityRole="button" accessibilityLabel="Live video. Tap to hide or show the controls, swipe up for the next live"
                onTouchStart={(e) => { touchStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() }; }}
                onTouchEnd={(e) => {
                  const st = touchStart.current;
                  touchStart.current = null;
                  if (st && classifyGesture(e.nativeEvent.pageX - st.x, e.nativeEvent.pageY - st.y, Date.now() - st.t) === 'swipe_up') void goNext();
                }}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
              <LiveSticker sticker={sticker} top={insets.top + 130} />
              {hostPaused && (
                <View accessibilityLiveRegion="polite" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#061826' }}>
                  <Avatar uri={r.host?.avatar_url} name={displayName(r.host)} size={84} />
                  <Text variant="h3" color={c.text}>{displayName(r.host)} will be right back</Text>
                  <Text variant="bodySmall" color={c.textMuted}>The live is paused. Stay here, it carries on when they return.</Text>
                </View>
              )}
              {!controlsHidden && (
                <View style={{ position: 'absolute', top: insets.top + 6, left: 0, right: 0, gap: 10 }}>
                  {topBar}
                  <Row gap={6} style={{ paddingHorizontal: 12 }}><LiveBadge /></Row>
                </View>
              )}
              {controlsHidden && (
                <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Leave live room" hitSlop={8}
                  style={{ position: 'absolute', top: insets.top + 8, right: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="close" size={24} color={c.text} />
                </Pressable>
              )}
              {hintVisible && !controlsHidden && (
                <View pointerEvents="none" style={{ position: 'absolute', top: '45%', alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.45)' }}>
                  <Text variant="caption" color={c.text}>Tap to hide controls · swipe up for the next live</Text>
                </View>
              )}
              <FloatingHearts hearts={reactions.hearts} onDone={reactions.removeHeart} bottom={insets.bottom + 70} />
              <View pointerEvents={controlsHidden ? 'none' : 'box-none'}
                style={{ position: 'absolute', left: 12, right: 12, bottom: gameOpen ? XYZ_PANEL_HEIGHT + insets.bottom + 8 : insets.bottom + 22, gap: 10, opacity: controlsHidden ? 0 : 1 }}>
                <GiftToasts roomId={roomId} />
                <JoinedLine joined={reactions.joined} />
                {chat}
              </View>
              {!controlsHidden && !gameOpen && (
                <Text pointerEvents="none" variant="caption" color="rgba(255,255,255,0.7)" style={{ position: 'absolute', bottom: insets.bottom + 2, alignSelf: 'center', fontSize: 11 }}>⌃ Swipe up for the next live</Text>
              )}
              {gameOpen && <XyzGame bottomInset={insets.bottom} onClose={() => setGameOpen(false)} />}
              <GameCenterSheet visible={gameCenterOpen} onClose={() => setGameCenterOpen(false)}
                onPlayXyz={() => { setGameCenterOpen(false); setGameOpen(true); track('xyz_opened', { room_id: roomId }); }} />
            </>
          )
        )}
        <GiftSheet roomId={roomId} visible={giftOpen} onClose={() => setGiftOpen(false)} host={r ? { name: displayName(r.host), avatar: r.host?.avatar_url } : null}
          pkOpponent={battleLive ? { roomId: opponentRoom!.id, name: displayName(opponentRoom!.host), avatar: opponentRoom!.host?.avatar_url } : null} />
        {r && <ProfileCard userId={cardUser} roomId={roomId} hostId={r.host_id} canModerate={!!room.data?.isRoomAdmin} isHost={false} onClose={() => setCardUser(null)} />}
        <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)} title="More">
          {r && (
            <View style={{ gap: 8 }}>
              <Button title={`Message ${displayName(r.host)}`} variant="secondary" onPress={() => { setMenuOpen(false); router.push({ pathname: '/chat/[userId]', params: { userId: r.host_id } }); }} />
              <Button title="Share this live" variant="secondary" onPress={() => { setMenuOpen(false); shareRoom(); }} />
              {liveGuest.isGuest ? (
                <Button title="Leave guest spot" variant="secondary" onPress={() => { setMenuOpen(false); void guestAction('leave_seat'); }} />
              ) : liveGuest.requested ? (
                <Button title="Cancel join request" variant="secondary" onPress={() => { setMenuOpen(false); void guestAction('leave_seat'); }} />
              ) : !battleLive && (
                <Button title="Request to join live" variant="secondary" onPress={() => { setMenuOpen(false); void guestAction('request_seat'); }} />
              )}
              {r.host_id !== userId && isFollowing && <Button title={`Unfollow ${displayName(r.host)}`} variant="ghost" onPress={() => { setMenuOpen(false); void toggleFollow(); }} />}
              <Button title="Report this live" variant="ghost" onPress={() => { setMenuOpen(false); reportRoom(); }} />
            </View>
          )}
        </Sheet>
      </StateView>
      <BigGiftBurst />
    </View>
  );
}

const GAMES_SEEN_KEY = 'zyna.gamesSeen';

/** The Games button shows a "new" dot until this phone has opened the Game Center once. */
function useGamesSeen() {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(GAMES_SEEN_KEY).then((v) => { if (live) setSeen(v === '1'); }, () => {});
    return () => { live = false; };
  }, []);
  const markSeen = () => {
    setSeen(true);
    AsyncStorage.setItem(GAMES_SEEN_KEY, '1').catch(() => {});
  };
  return { seen, markSeen };
}

const RANK_RINGS = ['#FFC24B', '#C9D3DE', '#D99A5B'];

function roundButton(backgroundColor: string) {
  return { width: 46, height: 46, borderRadius: 23, backgroundColor, alignItems: 'center', justifyContent: 'center' } as const;
}
