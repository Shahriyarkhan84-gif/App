import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GameCenterSheet } from '@/components/GameCenterSheet';
import { JoinSeatButton } from '@/components/JoinSeatButton';
import { Object3DButton } from '@/components/Object3DButton';
import { XYZ_PANEL_HEIGHT, XyzGame } from '@/components/XyzGame';
import { ChatPanel } from '@/components/ChatPanel';
import { BigGiftBurst, GiftSheet, GiftToasts } from '@/components/GiftSheet';
import type { PartyLayout, PartyMode, Seat } from '@/components/PartySeats';
import { PartyStage } from '@/components/LiveLazy';
import { StateView, type ViewState } from '@/components/StateView';
import { Avatar, Button, Row, Sheet, Text, ViewerCount } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { enforceInRoom, getLiveKitToken, rpc } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { useAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';
import { displayName, normalizeRoom, ROOM_SELECT, type Profile, type Room } from '@/lib/types';

const CAPACITY: Record<PartyMode, number> = { voice: 8, video: 5 };

type Person = Pick<Profile, 'id' | 'display_name' | 'username' | 'avatar_url'>;
type SeatRow = { seat: number; user_id: string; muted: boolean };
type Party = {
  room: Room;
  mode: PartyMode;
  seats: SeatRow[];
  requests: string[];
  people: Map<string, Person>;
  isAdmin: boolean;
  /** The host's room notice (null: the default line). */
  notice: string | null;
};

/** Voice / video party room (design canvas): host + guest seats, seat requests, chat and gifts. */
const PERSON = 'id,display_name,username,avatar_url';

export default function PartyRoomScreen() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const supabase = useSupabase();
  const { userId } = useAuth();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const [micOn, setMicOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  // Games in audio rooms too, for the host and everyone watching (owner, 22 Nov 2026).
  const [gameCenterOpen, setGameCenterOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState('');

  const party = useAsync<Party>(async () => {
    // One round trip: names and avatars come embedded with the seats and requests.
    const [room, seats, requests, admin, notice] = await Promise.all([
      supabase.from('rooms').select(ROOM_SELECT).eq('id', roomId).single(),
      supabase.from('room_seats').select(`seat,user_id,muted,profile:profiles(${PERSON})`).eq('room_id', roomId).order('seat'),
      // RLS returns the whole queue to the host/admins and only your own request to everyone else.
      supabase.from('seat_requests').select(`user_id,created_at,profile:profiles(${PERSON})`).eq('room_id', roomId).order('created_at'),
      supabase.from('room_admins').select('user_id').eq('room_id', roomId).eq('user_id', userId!).maybeSingle(),
      // The host's notice; read on its own so an older server without the column still opens the room.
      supabase.from('rooms').select('notice').eq('id', roomId).maybeSingle(),
    ]);
    if (room.error) throw room.error;
    if (seats.error) throw seats.error;
    const r = normalizeRoom(room.data as never);
    const embedded = [...(seats.data ?? []), ...(requests.data ?? [])] as unknown as { profile: Person | Person[] | null }[];
    const people = embedded.flatMap((x) => (Array.isArray(x.profile) ? x.profile : x.profile ? [x.profile] : []));
    return {
      room: r,
      mode: (r.mode === 'video' ? 'video' : 'voice') as PartyMode,
      seats: (seats.data ?? []).map(({ seat, user_id, muted }) => ({ seat, user_id, muted })) as SeatRow[],
      requests: (requests.data ?? []).map((r) => r.user_id),
      people: new Map(people.map((p) => [p.id, p])),
      isAdmin: !!admin.data,
      notice: notice.error ? null : ((notice.data as { notice: string | null } | null)?.notice ?? null),
    };
  }, [roomId, userId]);

  // Realtime doesn't apply the filter to DELETE events, so check the room (it's in both keys).
  const ownRoom = (e: { new: Record<string, unknown>; old: Record<string, unknown> }) => (e.new?.room_id ?? e.old?.room_id) === roomId;
  useRealtime('room_seats', `room_id=eq.${roomId}`, (e) => { if (ownRoom(e)) party.reload(); });
  useRealtime('seat_requests', `room_id=eq.${roomId}`, (e) => { if (ownRoom(e)) party.reload(); });
  // Viewer-count updates are patched in place; only a status change (live → ended) refetches.
  const [viewers, setViewers] = useState<number | null>(null);
  const status = useRef<string | undefined>(undefined);
  useEffect(() => {
    status.current = party.data?.room.status;
  }, [party.data?.room.status]);
  // The host's seat layout reaches everyone in the room as soon as it changes.
  const [liveLayout, setLiveLayout] = useState<PartyLayout | null>(null);
  useRealtime('rooms', `id=eq.${roomId}`, (e) => {
    const next = e.new as { status?: string; viewer_count?: number; party_layout?: string };
    if (typeof next.viewer_count === 'number') setViewers(next.viewer_count);
    if (next.party_layout === 'round' || next.party_layout === 'spotlight') setLiveLayout(next.party_layout);
    // Before the first load there's nothing to compare with; reloading then would restart the
    // load on every viewer-count update and the party could never finish loading.
    if (!status.current) return;
    if (next.status && next.status !== status.current) party.reload();
  });

  const p = party.data;
  const isHost = !!p && p.room.host_id === userId;
  const layout: PartyLayout = liveLayout ?? (p?.room.party_layout === 'round' ? 'round' : 'spotlight');
  const mySeat = p?.seats.find((s) => s.user_id === userId) ?? null;
  const role: 'host' | 'guest' | 'viewer' = isHost ? 'host' : mySeat ? 'guest' : 'viewer';
  const canManage = isHost || !!p?.isAdmin;
  const requested = !!p && !isHost && p.requests.includes(userId!);
  const queue = canManage && p ? p.requests : [];

  // A new token whenever your role changes (taking or leaving a seat changes what you may publish).
  // The token remembers the role it was issued for: the stage only connects with a token that
  // matches your current role (a just-approved guest must not join with their old viewer token).
  // Requested at once as a viewer (in parallel with the party), so most people connect a round trip sooner.
  const mayBeLive = !p || p.room.status === 'live';
  const token = useAsync(async () => {
    if (!mayBeLive) return null;
    return { ...(await getLiveKitToken(supabase, roomId, role)), role };
  }, [roomId, mayBeLive, role]);
  const [dropped, setDropped] = useState(false);
  const tokenErrorCode = token.error ? errorCode(token.error) : null;
  const reloadParty = party.reload;
  useEffect(() => {
    if (tokenErrorCode === 'muted_in_room' || tokenErrorCode === 'not_seated') reloadParty();
  }, [tokenErrorCode, reloadParty]);
  // Only the stage for the current token may report a dropped connection; an old stage closing
  // because the role changed (seat approved/left) is expected.
  const activeToken = useRef<string | null>(null);
  useEffect(() => {
    activeToken.current = token.data?.token ?? null;
  }, [token.data?.token]);
  // Stable per token: the LiveKit connect effect re-runs whenever these change identity, so inline
  // callbacks would reconnect (and re-alert) on every re-render. One alert per token, with a retry.
  const stageToken = token.data?.token ?? null;
  const reloadToken = token.reload;
  const onStageDisconnected = useCallback(() => {
    if (activeToken.current === stageToken) setDropped(true);
  }, [stageToken]);
  const alerted = useRef<string | null>(null);
  const onStageError = useMemo(() => (e: Error) => {
    if (alerted.current === stageToken) return;
    alerted.current = stageToken;
    Alert.alert('Microphone or camera problem', friendlyError(e), [
      { text: 'OK', style: 'cancel' },
      { text: 'Reconnect', onPress: () => { setDropped(false); reloadToken(); } },
    ]);
  }, [stageToken, reloadToken]);
  // Leaving the screen gives up your seat, so ghost guests don't hold seats.
  const seated = useRef(false);
  useEffect(() => {
    seated.current = role === 'guest';
  }, [role]);
  useEffect(() => () => {
    if (seated.current) void rpc(supabase, 'leave_seat', { p_room: roomId }).catch(() => undefined);
  }, [supabase, roomId]);

  const act = async (fn: () => Promise<unknown>, failTitle: string) => {
    if (busy) return; // one seat action at a time (double taps)
    setBusy(true);
    try {
      await fn();
      party.reload();
    } catch (e) {
      Alert.alert(failTitle, friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  // Host only, voice parties: switch between the Spotlight and Round table seat layouts.
  const switchLayout = () => {
    const next: PartyLayout = layout === 'round' ? 'spotlight' : 'round';
    setLiveLayout(next);
    void act(async () => {
      try { await rpc(supabase, 'set_party_layout', { p_layout: next }); } catch (e) { setLiveLayout(layout); throw e; }
    }, 'Could not change the layout');
  };

  const requestSeat = () => act(() => rpc(supabase, 'request_seat', { p_room: roomId }), 'Could not ask for a seat');
  const leaveSeat = () => act(() => rpc(supabase, 'leave_seat', { p_room: roomId }), 'Could not leave the seat');
  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    // The server's mute flag is what others see; if saving it fails, put the mic back so both agree.
    if (role === 'guest') void rpc(supabase, 'set_seat_muted', { p_room: roomId, p_muted: !next }).catch(() => setMicOn(!next));
  };
  const endParty = () =>
    Alert.alert('End the party?', 'Everyone leaves their seat.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End',
        style: 'destructive',
        onPress: () => act(async () => {
          const streamId = p?.room.current_stream_id;
          await rpc(supabase, 'end_live');
          if (streamId) router.replace({ pathname: '/host/summary', params: { streamId } });
          else router.replace('/host/dashboard');
        }, 'Could not end the party'),
      },
    ]);

  const person = (id: string) => p?.people.get(id);
  const seats: Seat[] = p
    ? [
        { seat: 0, user: { id: p.room.host_id, name: displayName(p.room.host), avatar_url: p.room.host?.avatar_url }, muted: isHost && !micOn },
        ...Array.from({ length: CAPACITY[p.mode] }, (_, i) => {
          const s = p.seats.find((x) => x.seat === i + 1);
          const who = s ? person(s.user_id) : undefined;
          return {
            seat: i + 1,
            user: s ? { id: s.user_id, name: displayName(who), avatar_url: who?.avatar_url } : null,
            muted: s ? (s.user_id === userId ? !micOn : s.muted) : false,
          };
        }),
      ]
    : [];

  const onSeatPress = (s: Seat) => {
    if (!s.user) {
      if (role === 'viewer' && !requested) void requestSeat();
      return;
    }
    if (canManage && s.seat > 0 && s.user.id !== userId) {
      const guest = s.user;
      Alert.alert(guest.name, undefined, [
        { text: 'View profile', onPress: () => router.push({ pathname: '/user/[id]', params: { id: guest.id } }) },
        { text: 'Remove from seat', style: 'destructive', onPress: () => act(async () => { await rpc(supabase, 'remove_from_seat', { p_room: roomId, p_user: guest.id }); void enforceInRoom(supabase, roomId, guest.id); }, 'Could not remove') },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    if (s.user.id !== userId) router.push({ pathname: '/user/[id]', params: { id: s.user.id } });
  };

  let state: ViewState = { kind: 'success' };
  if (!p) state = offline ? { kind: 'offline', onRetry: party.reload } : party.error ? { kind: 'error', error: party.error, onRetry: party.reload } : { kind: 'loading' };
  else if (p.room.status !== 'live') state = { kind: 'empty', title: 'This party has ended', body: `Follow ${displayName(p.room.host)} to know when they're live next.`, action: { title: 'Back to Party', onPress: () => router.dismissTo('/party') } };
  // Muted or no longer seated: the seat is gone, so reload and rejoin as a viewer (no error).
  else if (token.error && (errorCode(token.error) === 'muted_in_room' || errorCode(token.error) === 'not_seated')) state = { kind: 'loading' };
  else if (token.error) state = errorCode(token.error) === 'banned_from_room' || errorCode(token.error) === 'account_restricted'
    ? { kind: 'disabled', title: "You can't join this party", body: friendlyError(token.error) }
    : { kind: 'error', error: token.error, onRetry: token.reload };
  else if (dropped) state = { kind: 'error', error: new Error('connection_lost'), onRetry: () => { setDropped(false); token.reload(); } };
  else if (!token.data || token.data.role !== role) state = { kind: 'loading' };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar style="light" />
      <StateView state={state}>
        {p && token.data && (
          <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: gameOpen ? XYZ_PANEL_HEIGHT + insets.bottom + 8 : insets.bottom + 12, paddingHorizontal: 12, gap: 12 }}>
            <Row gap={8}>
              <Avatar uri={p.room.host?.avatar_url} name={displayName(p.room.host)} size={36} />
              <View style={{ flex: 1 }}>
                <Text variant="label" color={c.text} numberOfLines={1}>{p.room.title}</Text>
              </View>
              <ViewerCount count={viewers ?? p.room.viewer_count ?? 0} />
              {isHost && p.mode === 'voice' && (
                <Pressable onPress={switchLayout} disabled={busy} accessibilityRole="button" accessibilityLabel={layout === 'round' ? 'Switch to Spotlight seats' : 'Switch to Round table seats'} style={round('rgba(255,255,255,0.1)')}>
                  <Ionicons name={layout === 'round' ? 'grid-outline' : 'ellipse-outline'} size={20} color={c.text} />
                </Pressable>
              )}
              {/* The host's X ends the party (leaving would silently drop the broadcast). */}
              <Pressable onPress={isHost ? endParty : () => (router.canGoBack() ? router.back() : router.replace('/party'))} accessibilityRole="button" accessibilityLabel={isHost ? 'End party' : 'Leave party'} style={round('rgba(255,255,255,0.1)')}>
                <Ionicons name="close" size={22} color={c.text} />
              </Pressable>
            </Row>

            {/* Room notice (owner's pick A for audio live, 13 Nov); the host taps it to write their own. */}
            {p.mode === 'voice' && (
              <Pressable disabled={!isHost} onPress={() => { setNoticeDraft(p.notice ?? ''); setNoticeOpen(true); }} accessibilityRole={isHost ? 'button' : undefined}
                accessibilityLabel={isHost ? 'Edit room notice' : undefined}
                style={{ marginHorizontal: 12, marginTop: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="megaphone-outline" size={14} color={c.textMuted} />
                <Text variant="caption" color={c.textMuted} numberOfLines={2} style={{ flex: 1 }}>{p.notice || 'Room notice: be kind, no spam, no hate'}</Text>
                {isHost && <Ionicons name="create-outline" size={14} color={c.textMuted} />}
              </Pressable>
            )}
            {/* Seats are never cut off, so every empty (+) seat is always on screen (owner, 22 Nov 2026); the chat below takes what's left. */}
            {/* Video parties: the camera grid goes edge to edge, past the page's side padding (owner, 22 Nov 2026). */}
            <ScrollView style={{ flexGrow: 0, flexShrink: 0, marginHorizontal: p.mode === 'video' ? -12 : 0 }} contentContainerStyle={{ paddingVertical: 8 }}>
              <PartyStage
                key={token.data.token}
                token={token.data.token}
                url={token.data.url}
                mode={p.mode}
                layout={layout}
                seats={seats}
                publishing={role !== 'viewer'}
                micOn={micOn}
                onSeatPress={onSeatPress}
                onDisconnected={onStageDisconnected}
                onError={onStageError}
              />
            </ScrollView>

            <View style={{ flex: 1, justifyContent: 'flex-end', gap: 10 }}>
              <GiftToasts roomId={roomId} />
              <ChatPanel
                roomId={roomId}
                hostId={p.room.host_id}
                isHost={isHost}
                canModerate={canManage}
                onUserPress={(id) => router.push({ pathname: '/user/[id]', params: { id } })}
                actions={
                  <>
                    {role !== 'viewer' && (
                      <Pressable onPress={toggleMic} accessibilityRole="button" accessibilityLabel={micOn ? 'Mute your mic' : 'Unmute your mic'} style={round(micOn ? 'rgba(255,255,255,0.12)' : c.danger)}>
                        <Ionicons name={micOn ? 'mic' : 'mic-off'} size={20} color={c.text} />
                      </Pressable>
                    )}
                    {/* Seat requests (host and room admins): an icon with a count, instead of the big Requests button (owner, 22 Nov 2026). The X at the top ends the party. */}
                    {canManage && (
                      <Pressable onPress={() => setQueueOpen(true)} accessibilityRole="button" accessibilityLabel={`Seat requests${queue.length ? `, ${queue.length} waiting` : ''}`} style={round('rgba(255,255,255,0.12)')}>
                        <Ionicons name="people-outline" size={20} color={c.text} />
                        {queue.length > 0 && (
                          <View style={{ position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EF4444', borderWidth: 1.5, borderColor: '#0B0F19' }}>
                            <Text style={{ fontSize: 10, fontWeight: '800' }} color="#FFFFFF">{queue.length}</Text>
                          </View>
                        )}
                      </Pressable>
                    )}
                    <Pressable onPress={() => setGameCenterOpen(true)} accessibilityRole="button" accessibilityLabel="Games" style={round('rgba(255,255,255,0.12)')}>
                      <Ionicons name="game-controller-outline" size={20} color={c.text} />
                    </Pressable>
                    {/* Viewers: "✋ Join" asks for a seat (tap again to cancel). Once seated, the mic button above mutes / unmutes you (owner, 22 Nov 2026). */}
                    {role === 'viewer' && <JoinSeatButton requested={requested} busy={busy} onPress={requested ? leaveSeat : requestSeat} />}
                    {!isHost && (
                      <Object3DButton kind="gift" size={42} accessibilityLabel="Send a gift" onPress={() => setGiftOpen(true)} />
                    )}
                  </>
                }
              />
              <Row gap={8}>
                {role === 'guest' && <Button title="Leave seat" variant="secondary" loading={busy} onPress={leaveSeat} style={{ flex: 1 }} />}
              </Row>
            </View>
          </View>
        )}
      </StateView>
      {isHost && state.kind === 'error' && (
        // The host can always end the party, even when the stage can't connect.
        <View style={{ position: 'absolute', left: 24, right: 24, bottom: insets.bottom + 24 }}>
          <Button title="End party" variant="danger" onPress={endParty} loading={busy} />
        </View>
      )}

      <Sheet visible={noticeOpen} onClose={() => setNoticeOpen(false)} title="Room notice">
        <View style={{ gap: 12 }}>
          <TextInput value={noticeDraft} onChangeText={(t) => setNoticeDraft(t.slice(0, 80))} placeholder="Welcome! Be kind, no spam." placeholderTextColor={c.textMuted} multiline
            accessibilityLabel="Room notice" style={{ minHeight: 64, color: c.text, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', textAlignVertical: 'top' }} />
          <Text variant="caption" color={c.textMuted}>{noticeDraft.length}/80 · everyone in your room sees it</Text>
          <Button title="Save notice" loading={busy} onPress={() => act(async () => { await rpc(supabase, 'set_room_notice', { p_notice: noticeDraft }); setNoticeOpen(false); party.reload(); }, 'Could not save the notice')} />
        </View>
      </Sheet>
      <Sheet visible={queueOpen} onClose={() => setQueueOpen(false)} title="Seat requests">
        {queue.length === 0 ? (
          <Text muted>No one is waiting for a seat.</Text>
        ) : (
          <ScrollView style={{ maxHeight: 360 }}>
            {queue.map((id) => {
              const who = person(id);
              return (
                <Row key={id} gap={10} style={{ paddingVertical: 8 }}>
                  <Avatar uri={who?.avatar_url} name={displayName(who)} size={36} />
                  <Text style={{ flex: 1 }} numberOfLines={1}>{displayName(who)}</Text>
                  <Button title="Decline" variant="ghost" size="sm" disabled={busy} onPress={() => act(() => rpc(supabase, 'remove_from_seat', { p_room: roomId, p_user: id }), 'Could not decline')} />
                  <Button title="Approve" size="sm" loading={busy} onPress={() => act(() => rpc(supabase, 'approve_seat', { p_room: roomId, p_user: id }), 'Could not approve')} />
                </Row>
              );
            })}
          </ScrollView>
        )}
      </Sheet>
      {gameOpen && <XyzGame bottomInset={insets.bottom} onClose={() => setGameOpen(false)} />}
      <GameCenterSheet visible={gameCenterOpen} onClose={() => setGameCenterOpen(false)} onPlayXyz={() => { setGameCenterOpen(false); setGameOpen(true); }} />
      <GiftSheet roomId={roomId} visible={giftOpen} onClose={() => setGiftOpen(false)} host={p ? { name: displayName(p.room.host), avatar: p.room.host?.avatar_url } : null} />
      <BigGiftBurst />
    </View>
  );
}

function round(backgroundColor: string) {
  return { width: 44, height: 44, borderRadius: 22, backgroundColor, alignItems: 'center', justifyContent: 'center' } as const;
}
