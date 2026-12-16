import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalParticipant } from '@livekit/components-react';
import { type LocalVideoTrack, VideoPresets } from 'livekit-client';
import { useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Alert } from '@/lib/alert';
import { invokeFn, rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';
import { displayName } from '@/lib/types';

import { Object3DButton } from './Object3DButton';
import { useFacing } from './liveFacing';
import { Avatar, Button, Row, Sheet, Text } from './ui';

type Icon = ComponentProps<typeof Ionicons>['name'];
type Panel = 'comments' | 'newcomers';

/** A clear-glass round button with an optional label under it (Figma glass kit "Rail button"). */
function GlassTool({ icon, label, onPress, active, dot, disabled, size = 52, tint, hideLabel }: {
  icon: Icon; label: string; onPress: () => void; active?: boolean; dot?: boolean | number; disabled?: boolean; size?: number; tint?: string; hideLabel?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active, disabled }}
      hitSlop={4} style={{ alignItems: 'center', gap: 5, opacity: disabled ? 0.4 : 1 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: c.glassFill, borderWidth: active ? 2 : 1, borderColor: active ? c.primary : c.glassEdge }}>
        <Ionicons name={icon} size={Math.round(size * 0.44)} color={tint ?? c.text} />
        {!!dot && (
          <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: c.danger }}>
            {typeof dot === 'number' && <Text variant="caption" color="#fff" style={{ fontSize: 9, fontWeight: '700' }}>{dot}</Text>}
          </View>
        )}
      </View>
      {!hideLabel && <Text variant="caption" color={c.text} numberOfLines={1} style={{ fontSize: 11, fontWeight: '700' }}>{label}</Text>}
    </Pressable>
  );
}

/**
 * The host's dock (Figma "Host dock"): PK, Mic and the Tools button in one glass pill at the
 * bottom right. Must render inside <LiveStage> (Mic reads the LiveKit room).
 */
export function HostDock({ onPk, onGames, onGift, toolsOpen, onTools }: { onPk?: () => void; onGames?: () => void; /** During a PK: gift the opponent. */ onGift?: () => void; toolsOpen: boolean; onTools: () => void }) {
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const [busy, setBusy] = useState(false);
  const toggleMic = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (e) {
      Alert.alert("Couldn't change the mic", friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, borderRadius: 32, backgroundColor: 'rgba(5,11,20,0.45)', borderWidth: 1, borderColor: c.glassEdge }}>
      {onPk && <GlassTool size={46} hideLabel icon="flash-outline" label="PK battle" tint="#FDE68A" onPress={onPk} />}
      {/* Hosts can gift the opponent during a PK (owner, 20 Nov). */}
      {onGift && <Object3DButton kind="gift" size={44} accessibilityLabel="Send a gift to your opponent" onPress={onGift} />}
      {/* Games in the host's own live too (owner, 19 Nov). */}
      {onGames && <GlassTool size={46} hideLabel icon="game-controller-outline" label="Games" onPress={onGames} />}
      <GlassTool size={46} hideLabel icon={isMicrophoneEnabled ? 'mic-outline' : 'mic-off-outline'} label={isMicrophoneEnabled ? 'Mute your mic' : 'Unmute your mic'}
        active={isMicrophoneEnabled} tint={isMicrophoneEnabled ? undefined : c.danger} onPress={() => void toggleMic()} disabled={busy} />
      <Pressable onPress={onTools} accessibilityRole="button" accessibilityLabel={toolsOpen ? 'Close host tools' : 'Host tools'} accessibilityState={{ expanded: toolsOpen }} hitSlop={4}>
        {toolsOpen ? (
          <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassFill, borderWidth: 2, borderColor: c.primary }}>
            <Ionicons name="close" size={22} color={c.text} />
          </View>
        ) : (
          <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' }}>
            <Ionicons name="apps-outline" size={22} color="#06121F" />
          </LinearGradient>
        )}
      </Pressable>
    </View>
  );
}

/**
 * Host tools card (opens above the dock): Flip, HD, Beauty, Guests, Share, Mirror, Comments,
 * Recorder, Newcomers. Must render inside <LiveStage> (camera tools read the LiveKit room).
 */
export function HostToolsCard({ visible, onClose, roomId, sticker, onShare, onBeauty, beautyOn, onGuests, guestRequests, bottom }: {
  visible: boolean;
  onClose: () => void;
  roomId: string;
  sticker: string | null;
  onShare: () => void;
  onBeauty: () => void;
  beautyOn: boolean;
  onGuests: () => void;
  guestRequests: number;
  /** Distance from the bottom of the stage to the card's bottom edge (just above the dock). */
  bottom: number;
}) {
  const supabase = useSupabase();
  const { cameraTrack } = useLocalParticipant();
  const { facing, setFacing, mirror, setMirror } = useFacing();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [hd, setHd] = useState(true);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, failed: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      Alert.alert(failed, friendlyError(e));
    } finally {
      setBusy(null);
    }
  };
  const track = cameraTrack?.track as LocalVideoTrack | undefined;
  const flip = () => run('flip', async () => {
    const next = facing === 'user' ? 'environment' : 'user';
    if (track) await track.restartTrack({ facingMode: next, resolution: (hd ? VideoPresets.h1080 : VideoPresets.h720).resolution });
    setFacing(next);
  }, "Couldn't switch camera");
  // HD: 1080p for a strong connection, 720p to save data on a weak one.
  const toggleHd = () => run('hd', async () => {
    if (track) await track.restartTrack({ facingMode: facing, resolution: (hd ? VideoPresets.h720 : VideoPresets.h1080).resolution });
    setHd(!hd);
  }, "Couldn't change the quality");
  const toggleRecorder = () => run('rec', async () => {
    const r = await invokeFn<{ recording: boolean }>(supabase, 'live-record', { on: !recording });
    setRecording(r.recording);
    Alert.alert(r.recording ? 'Recording' : 'Recording stopped', r.recording ? 'Your live is being saved. The replay appears on your profile after you end.' : 'The part you recorded will appear on your profile.');
  }, "Couldn't change recording");
  // Stickers are no longer offered; one set before can still be taken off.
  const removeSticker = () => run('sticker', async () => {
    await rpc(supabase, 'set_live_sticker', { p_sticker: null });
    onClose();
  }, "Couldn't remove the sticker");

  const then = (fn: () => void) => () => { onClose(); fn(); };
  const cell = { width: '33.33%', alignItems: 'center', paddingVertical: 7 } as const;
  return (
    <>
      {visible && (
        <>
          {/* Soft dim behind the card; tapping it closes the card. */}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close host tools"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(3,6,13,0.35)' }} />
          <View style={{ position: 'absolute', right: 12, bottom, width: 248, padding: 14, paddingBottom: 10, borderRadius: 26,
            backgroundColor: 'rgba(10,15,33,0.86)', borderWidth: 1, borderColor: c.glassEdge }}>
            <Row style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <Text variant="h3" color={c.text} style={{ fontSize: 16 }}>Host tools</Text>
              <Text variant="caption" color={c.textMuted} style={{ fontSize: 11 }}>{sticker ? '10 tools' : '9 tools'}</Text>
            </Row>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              <View style={cell}><GlassTool icon="camera-reverse-outline" label="Flip" onPress={flip} disabled={busy !== null} /></View>
              <View style={cell}><GlassTool icon="sparkles-outline" label={hd ? 'HD' : 'SD'} active={hd} tint="#FDE68A" onPress={toggleHd} disabled={busy !== null} /></View>
              <View style={cell}><GlassTool icon="color-wand-outline" label="Beauty" active={beautyOn} tint="#A5F3FC" onPress={then(onBeauty)} /></View>
              <View style={cell}><GlassTool icon="people-outline" label="Guests" dot={guestRequests || false} onPress={then(onGuests)} /></View>
              <View style={cell}><GlassTool icon="share-outline" label="Share" onPress={then(onShare)} /></View>
              <View style={cell}><GlassTool icon="swap-horizontal-outline" label="Mirror" active={mirror} onPress={() => setMirror(!mirror)} disabled={facing !== 'user'} /></View>
              <View style={cell}><GlassTool icon="chatbox-ellipses-outline" label="Comments" onPress={() => { onClose(); setPanel('comments'); }} /></View>
              <View style={cell}><GlassTool icon="videocam-outline" label={recording ? 'Recording' : 'Recorder'} active={recording} onPress={() => void toggleRecorder()} disabled={busy !== null} /></View>
              <View style={cell}><GlassTool icon="person-add-outline" label="Newcomers" onPress={() => { onClose(); setPanel('newcomers'); }} /></View>
              {sticker && <View style={cell}><GlassTool icon="close-circle-outline" label="No sticker" onPress={() => void removeSticker()} /></View>}
            </View>
          </View>
        </>
      )}
      <Sheet visible={panel !== null} onClose={() => setPanel(null)} tone="live" title={panel ? PANEL_TITLE[panel] : undefined}>
        {panel === 'comments' && <CommentsPanel roomId={roomId} onDone={() => setPanel(null)} />}
        {panel === 'newcomers' && <NewcomersPanel roomId={roomId} />}
      </Sheet>
    </>
  );
}

const PANEL_TITLE: Record<Panel, string> = {
  comments: 'Comments', newcomers: 'Newcomers',
};

const CHAT_MODES = [['everyone', 'Everyone'], ['followers', 'Followers only'], ['off', 'Off']] as const;
const SLOW = [[0, 'Off'], [5, '5 s'], [10, '10 s'], [30, '30 s']] as const;

function CommentsPanel({ roomId, onDone }: { roomId: string; onDone: () => void }) {
  const supabase = useSupabase();
  const current = useAsync(async () => {
    const { data } = await supabase.from('rooms').select('chat_mode,chat_slow_seconds').eq('id', roomId).maybeSingle();
    return (data as { chat_mode?: string; chat_slow_seconds?: number } | null) ?? null;
  }, [roomId]);
  const [mode, setMode] = useState<string | null>(null);
  const [slow, setSlow] = useState<number | null>(null);
  const m = mode ?? current.data?.chat_mode ?? 'everyone';
  const s = slow ?? current.data?.chat_slow_seconds ?? 0;
  const save = async () => {
    try {
      await rpc(supabase, 'set_chat_settings', { p_mode: m, p_slow_seconds: s });
      onDone();
    } catch (e) {
      Alert.alert("Couldn't save", friendlyError(e));
    }
  };
  const chip = (on: boolean, label: string, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: on ? c.primary : c.surfaceRaised }}>
      <Text variant="label" color={on ? c.primaryText : c.text} style={{ fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 12 }}>
      <Text variant="caption" color={c.textMuted}>Who can comment in your live</Text>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>{CHAT_MODES.map(([id, label]) => chip(m === id, label, () => setMode(id)))}</Row>
      <Text variant="caption" color={c.textMuted}>Slow mode: one comment per person every…</Text>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>{SLOW.map(([v, label]) => chip(s === v, label, () => setSlow(v)))}</Row>
      <Text variant="caption" color={c.textFaint}>You and your room admins can always comment.</Text>
      <Button title="Save" onPress={() => void save()} />
    </View>
  );
}

type Newcomer = { user_id: string; display_name: string | null; username: string | null; avatar_url: string | null };

function NewcomersPanel({ roomId }: { roomId: string }) {
  const supabase = useSupabase();
  const list = useAsync(async () => rpc<Newcomer[]>(supabase, 'live_newcomers'), [roomId]);
  const [welcomed, setWelcomed] = useState<Set<string>>(() => new Set());
  const welcome = async (n: Newcomer) => {
    try {
      await rpc(supabase, 'send_chat_message', { p_room: roomId, p_body: `welcome~@${displayName(n)}` });
      setWelcomed((w) => new Set(w).add(n.user_id));
    } catch (e) {
      Alert.alert("Couldn't send", friendlyError(e));
    }
  };
  const rows = list.data ?? [];
  return (
    <View style={{ gap: 8 }}>
      <Text variant="caption" color={c.textMuted}>Watching you for the first time. A welcome makes them stay.</Text>
      {list.loading && !list.data ? <Text color={c.textMuted}>Loading…</Text>
        : rows.length === 0 ? <Text color={c.textMuted} style={{ paddingVertical: 12 }}>No new viewers right now.</Text>
        : (
          <ScrollView style={{ maxHeight: 320 }}>
            {rows.map((n) => (
              <Row key={n.user_id} style={{ paddingVertical: 8 }}>
                <Avatar uri={n.avatar_url} name={displayName(n)} size={40} />
                <Text variant="label" color={c.text} numberOfLines={1} style={{ flex: 1 }}>{displayName(n)}</Text>
                <Button title={welcomed.has(n.user_id) ? 'Welcomed' : 'Welcome'} size="sm" variant={welcomed.has(n.user_id) ? 'secondary' : 'primary'}
                  disabled={welcomed.has(n.user_id)} onPress={() => void welcome(n)} />
              </Row>
            ))}
          </ScrollView>
        )}
    </View>
  );
}
