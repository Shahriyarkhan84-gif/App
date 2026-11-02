import Ionicons from '@expo/vector-icons/Ionicons';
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

import { useFacing } from './liveFacing';
import { Avatar, Button, Row, Sheet, Text } from './ui';

type Icon = ComponentProps<typeof Ionicons>['name'];
type Panel = 'main' | 'comments' | 'newcomers';

/** A clear-glass round button with its label under it (Figma glass kit). */
function GlassTool({ icon, label, onPress, active, dot, disabled, size = 52, tint }: {
  icon: Icon; label: string; onPress: () => void; active?: boolean; dot?: boolean | number; disabled?: boolean; size?: number; tint?: string;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active, disabled }}
      style={{ alignItems: 'center', gap: 5, opacity: disabled ? 0.4 : 1 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: c.glassFill, borderWidth: active ? 1.5 : 1, borderColor: active ? c.primary : c.glassEdge }}>
        <Ionicons name={icon} size={Math.round(size * 0.44)} color={tint ?? c.text} />
        {!!dot && (
          <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: c.danger }}>
            {typeof dot === 'number' && <Text variant="caption" color="#fff" style={{ fontSize: 9, fontWeight: '700' }}>{dot}</Text>}
          </View>
        )}
      </View>
      <Text variant="caption" color={c.text} numberOfLines={1} style={{ fontSize: 10, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3 }}>{label}</Text>
    </Pressable>
  );
}

/**
 * The host's side rail on the live screen: Flip, Mic, HD, Beauty, PK, Guests and Tools (the rest
 * of the tools are in the Tools sheet). Must render inside <LiveStage> (reads the LiveKit room).
 */
export function HostRail({ onBeauty, onPk, onGuests, guestRequests, onTools, beautyOn, compact }: {
  /** PK battle (half-height video): Mic, Beauty and Tools only. */
  compact?: boolean;
  onBeauty: () => void;
  onPk?: () => void;
  onGuests: () => void;
  guestRequests: number;
  onTools: () => void;
  beautyOn: boolean;
}) {
  const { localParticipant, isMicrophoneEnabled, cameraTrack } = useLocalParticipant();
  const { facing, setFacing } = useFacing();
  const [hd, setHd] = useState(true);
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
  return (
    <View style={{ gap: 10, alignItems: 'center' }}>
      {!compact && <GlassTool size={46} icon="camera-reverse-outline" label="Flip" onPress={flip} disabled={busy !== null} />}
      <GlassTool size={46} icon={isMicrophoneEnabled ? 'mic-outline' : 'mic-off-outline'} label={isMicrophoneEnabled ? 'Mic' : 'Mic off'} active={isMicrophoneEnabled}
        tint={isMicrophoneEnabled ? undefined : c.danger} onPress={() => run('mic', () => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled), "Couldn't change the mic")} />
      {!compact && <GlassTool size={46} icon="sparkles-outline" label={hd ? 'HD' : 'SD'} active={hd} tint="#FDE68A" onPress={toggleHd} disabled={busy !== null} />}
      <GlassTool size={46} icon="color-wand-outline" label="Beauty" active={beautyOn} tint="#F9A8D4" onPress={onBeauty} />
      {onPk && !compact && <GlassTool size={46} icon="flash-outline" label="PK" tint="#FDE68A" onPress={onPk} />}
      {!compact && <GlassTool size={46} icon="people-outline" label="Guests" dot={guestRequests || false} onPress={onGuests} />}
      <GlassTool size={46} icon="ellipsis-horizontal" label="Tools" onPress={onTools} />
    </View>
  );
}

/**
 * Tools sheet (the rail's ⋯): Share, Mirror, Comments, Recorder, Newcomers. Must render inside
 * <LiveStage> (Mirror reads the camera).
 */
export function HostToolsSheet({ visible, onClose, roomId, sticker, onShare }: {
  visible: boolean;
  onClose: () => void;
  roomId: string;
  sticker: string | null;
  onShare: () => void;
}) {
  const supabase = useSupabase();
  const { facing, mirror, setMirror } = useFacing();
  const [panel, setPanel] = useState<Panel>('main');
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);

  const close = () => { setPanel('main'); onClose(); };
  const toggleRecorder = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await invokeFn<{ recording: boolean }>(supabase, 'live-record', { on: !recording });
      setRecording(r.recording);
      Alert.alert(r.recording ? 'Recording' : 'Recording stopped', r.recording ? 'Your live is being saved. The replay appears on your profile after you end.' : 'The part you recorded will appear on your profile.');
    } catch (e) {
      Alert.alert("Couldn't change recording", friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  // Stickers are no longer offered; one set before can still be taken off.
  const removeSticker = async () => {
    try {
      await rpc(supabase, 'set_live_sticker', { p_sticker: null });
      close();
    } catch (e) {
      Alert.alert("Couldn't remove the sticker", friendlyError(e));
    }
  };

  const cell = { width: '33.33%', alignItems: 'center', paddingVertical: 8 } as const;
  return (
    <Sheet visible={visible} onClose={close} tone="live" title={panel === 'main' ? 'Host tools' : undefined}>
      {panel !== 'main' && (
        <Pressable onPress={() => setPanel('main')} accessibilityRole="button" accessibilityLabel="Back to tools" hitSlop={8}>
          <Row gap={6}>
            <Ionicons name="chevron-back" size={22} color={c.text} />
            <Text variant="h2" color={c.text}>{PANEL_TITLE[panel]}</Text>
          </Row>
        </Pressable>
      )}
      {panel === 'main' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <View style={cell}><GlassTool icon="share-social-outline" label="Share" onPress={() => { close(); onShare(); }} /></View>
          <View style={cell}><GlassTool icon="swap-horizontal-outline" label="Mirror" active={mirror} onPress={() => setMirror(!mirror)} disabled={facing !== 'user'} /></View>
          <View style={cell}><GlassTool icon="chatbox-ellipses-outline" label="Comments" onPress={() => setPanel('comments')} /></View>
          <View style={cell}><GlassTool icon="videocam-outline" label={recording ? 'Recording' : 'Recorder'} active={recording} onPress={() => void toggleRecorder()} disabled={busy} /></View>
          <View style={cell}><GlassTool icon="person-add-outline" label="Newcomers" onPress={() => setPanel('newcomers')} /></View>
          {sticker && <View style={cell}><GlassTool icon="close-circle-outline" label="Remove sticker" onPress={() => void removeSticker()} /></View>}
        </View>
      )}
      {panel === 'comments' && <CommentsPanel roomId={roomId} onDone={close} />}
      {panel === 'newcomers' && <NewcomersPanel roomId={roomId} />}
    </Sheet>
  );
}

const PANEL_TITLE: Record<Exclude<Panel, 'main'>, string> = {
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
      style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: on ? c.primary : c.surfaceRaised }}>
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
      await rpc(supabase, 'send_chat_message', { p_room: roomId, p_body: `Welcome ${displayName(n)} 👋` });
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
