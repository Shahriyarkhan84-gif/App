import { getLocales } from 'expo-localization';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, useWindowDimensions, View } from 'react-native';

import { Alert, confirmAction } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { enforceInRoom, rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useRealtime } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts, liveColors as c } from '@/lib/theme';
import { displayName, type ChatMessage } from '@/lib/types';

import { useFanClubMembers } from './FanClub';
import { LevelBadge, useLevelsOf } from './LevelBadge';
import { Avatar, Button, Sheet, Text } from './ui';

/** The rules line at the top of every live chat. */
export const SYSTEM_NOTICE = 'Minors are strictly prohibited from using Zynalive. Our review team monitors live content 24/7 to stop content that may be harmful or that breaks our community guidelines. If you see a violation, please report it right away.';

// The whole live's chat stays on screen (most recent messages, up to this many).
const MAX_CHAT = 300;
const SELECT = 'id,room_id,sender_id,body,status,kind,created_at,sender:profiles!messages_sender_id_fkey(display_name,username,avatar_url)';

type Props = {
  roomId: string;
  hostId: string;
  canModerate: boolean;
  isHost: boolean;
  onUserPress?: (userId: string) => void;
  /** Input hint ("Say Hi…" in the viewer room). */
  placeholder?: string;
  /** How tall the message list may grow; ignored when `fill` is set. */
  listMaxHeight?: number;
  /** Let the message list take all the space the parent gives (PK layout, chat under the videos). */
  fill?: boolean;
  /** No message box (the host's live screen); messages only. */
  hideInput?: boolean;
  /** Space kept free on the right of the message list (a side rail of buttons). */
  listInsetRight?: number;
};

export function ChatPanel({ roomId, hostId, canModerate, isHost, onUserPress, actions, placeholder = 'Say something…', listMaxHeight, fill = false, hideInput = false, listInsetRight = 0 }: Props & { actions?: ReactNode }) {
  const supabase = useSupabase();
  const track = useAnalytics();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  const senderCache = useRef(new Map<string, ChatMessage['sender']>());
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const streamRef = useRef<string | null>(null);
  const fans = useFanClubMembers(hostId);
  // Wealth badge for viewers, Host badge for the host (level privileges, owner 13 Nov).
  const levels = useLevelsOf(messages.map((m) => m.sender_id));

  const refresh = useCallback(async () => {
    // Chat belongs to one live: show everything said in the current live, nothing from earlier ones
    // (owner, 19 Nov). Offline (no current live): empty.
    const { data: room } = await supabase.from('rooms').select('status,current_stream_id').eq('id', roomId).maybeSingle();
    const r = room as { status: string; current_stream_id: string | null } | null;
    const streamId = r?.status === 'live' ? r.current_stream_id : null;
    streamRef.current = streamId;
    if (!streamId) {
      setMessages([]);
      return;
    }
    const query = (cols: string) => supabase.from('messages').select(cols).eq('room_id', roomId).eq('stream_id', streamId).eq('status', 'visible')
      .order('created_at', { ascending: false }).limit(MAX_CHAT);
    let { data, error } = await query(SELECT);
    // A server without messages.kind yet (system lines, 20261113070000): read the chat without it.
    if (error && /kind/.test(error.message ?? '')) ({ data } = await query(SELECT.replace(',kind', '')));
    const rows = ((data ?? []) as unknown as ChatMessage[]).reverse();
    rows.forEach((m) => senderCache.current.set(m.sender_id, m.sender));
    setMessages(rows);
  }, [supabase, roomId]);

  useEffect(() => {
    const t = setTimeout(() => void refresh(), 0);
    // Reconcile periodically so messages hidden by AI moderation disappear
    // (hidden rows are filtered by RLS, so no realtime event reaches viewers).
    const interval = setInterval(() => void refresh(), 15000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [refresh]);

  useRealtime('messages', `room_id=eq.${roomId}`, async (payload) => {
    if (payload.eventType !== 'INSERT') return;
    const m = payload.new as unknown as ChatMessage;
    if (m.status !== 'visible') return;
    // A message from a newer live (the host went live again): start that live's chat fresh.
    const sid = (payload.new as { stream_id?: string | null }).stream_id ?? null;
    if (sid !== streamRef.current) {
      void refresh();
      return;
    }
    if (!senderCache.current.has(m.sender_id)) {
      const { data } = await supabase.from('profiles').select('display_name,username,avatar_url').eq('id', m.sender_id).maybeSingle();
      senderCache.current.set(m.sender_id, data);
    }
    setMessages((prev) => (prev.some((p) => p.id === m.id) ? prev : [...prev.slice(-(MAX_CHAT - 1)), { ...m, sender: senderCache.current.get(m.sender_id) }]));
  });

  const send = async () => {
    const body = draft.trim();
    // The keyboard's send key ignores the button's disabled state; a ref also catches two presses
    // in the same frame.
    if (!body || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    try {
      await rpc(supabase, 'send_chat_message', { p_room: roomId, p_body: body });
      // Keep anything typed while it was sending.
      setDraft((d) => (d.trim() === body ? '' : d));
      track('chat_sent', { room_id: roomId });
    } catch (e) {
      Alert.alert('Message not sent', friendlyError(e));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const translate = async (m: ChatMessage) => {
    setSelected(null);
    const language = getLocales()[0]?.languageCode ?? 'en';
    try {
      await rpc(supabase, 'request_translation', { p_message_id: m.id, p_language: language });
      // The Translation agent runs in the background; poll briefly for the result.
      for (let i = 0; i < 10; i++) {
        const { data } = await supabase.from('message_translations').select('body').eq('message_id', m.id).eq('language', language).maybeSingle();
        if (data) {
          setTranslations((t) => ({ ...t, [m.id]: data.body }));
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      Alert.alert('Translation', 'Translation is taking longer than usual. Try again shortly.');
    } catch (e) {
      Alert.alert('Translation failed', friendlyError(e));
    }
  };

  // Mute and kick last until the live ends; block until the host unblocks (owner, 19 Nov).
  const moderate = async (m: ChatMessage, action: 'mute' | 'kick' | 'block') => {
    setSelected(null);
    try {
      await rpc(supabase, 'room_moderate', { p_room: roomId, p_target: m.sender_id, p_action: action, p_minutes: null });
      void enforceInRoom(supabase, roomId, m.sender_id);
      Alert.alert('Done', `${displayName(m.sender)} was ${action === 'mute' ? 'muted until the live ends' : action === 'kick' ? 'kicked until the live ends' : 'blocked until you unblock them'}.`);
    } catch (e) {
      Alert.alert('Action failed', friendlyError(e));
    }
  };

  const makeAdmin = async (m: ChatMessage) => {
    setSelected(null);
    try {
      await rpc(supabase, 'set_room_admin', { p_user: m.sender_id, p_enabled: true });
      Alert.alert('Room admin added', `${displayName(m.sender)} can now help moderate while you're live.`);
    } catch (e) {
      Alert.alert('Could not add admin', friendlyError(e));
    }
  };

  const report = async (m: ChatMessage) => {
    setSelected(null);
    try {
      await rpc(supabase, 'report_content', { p_target_type: 'message', p_target_id: String(m.id), p_reason: 'Reported from live chat' });
      track('report_submitted', { target_type: 'message' });
      Alert.alert('Thanks', 'Our moderators will review this message.');
    } catch (e) {
      Alert.alert('Report failed', friendlyError(e));
    }
  };

  const canActOn = (m: ChatMessage) => canModerate && m.sender_id !== hostId;
  // Chat size (owner, 13 Nov, like the reference): the left ~72% of the screen, about a third of its
  // height, so the video and the buttons on the right stay clear.
  const { height: screenH } = useWindowDimensions();
  const maxH = listMaxHeight ?? Math.round(Math.min(Math.max(screenH * 0.3, 200), 320));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ gap: 8, flex: fill ? 1 : undefined }}>
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => String(m.id)}
        style={fill ? { flex: 1, width: '72%' } : { maxHeight: maxH, width: '72%' }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ paddingRight: listInsetRight }}
        // Small avatar, the name above, the message as a plain line (no bubble).
        // Shown to everyone as they enter (owner, 13 Nov).
        ListHeaderComponent={
          <View style={{ marginVertical: 4, padding: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.35)' }}>
            <Text style={{ fontSize: 12, lineHeight: 17 }} color="#7DD3FC">
              <Text style={{ fontSize: 12, fontWeight: '800' }} color="#7DD3FC">System notice: </Text>
              {SYSTEM_NOTICE}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          // Server lines: "<name> joined", "<name> has been muted / kicked by <name>".
          if (item.kind === 'system') {
            const moderation = / has been (muted|kicked) by /.test(item.body);
            return (
              <Text style={{ marginVertical: 3, fontSize: 13, lineHeight: 18, fontStyle: moderation ? 'normal' : 'italic', textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}
                color={moderation ? '#F59E0B' : c.textMuted}>
                {item.body}
              </Text>
            );
          }
          const host = item.sender_id === hostId;
          return (
            <Pressable onLongPress={() => setSelected(item)} onPress={() => onUserPress?.(item.sender_id)} accessibilityHint="Long press for options"
              style={{ flexDirection: 'row', gap: 8, marginVertical: 5, alignItems: 'flex-start' }}>
              <Avatar uri={item.sender?.avatar_url} name={displayName(item.sender)} size={30} />
              <View style={{ flexShrink: 1, gap: 2, maxWidth: '86%' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {levels.has(item.sender_id) && <LevelBadge kind={host ? 'host' : 'wealth'} level={host ? levels.get(item.sender_id)!.host : levels.get(item.sender_id)!.wealth} />}
                  <Text variant="caption" numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 17, fontWeight: '700' }} color={host ? c.gold : c.accent}>
                    {fans.has(item.sender_id) && <Text variant="caption" color={c.gold} style={{ fontSize: 12, fontWeight: '700' }}>Fan · </Text>}
                    {host ? `${displayName(item.sender)} · Host` : displayName(item.sender)}
                  </Text>
                </View>
                {/* No chat bubbles (owner, 8 Nov): plain lines, with a shadow so they stay readable over video. */}
                <View style={{ alignSelf: 'flex-start' }}>
                  <Text color={c.text} style={{ fontSize: 15, lineHeight: 20, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}>{translations[item.id] ?? item.body}</Text>
                  {translations[item.id] && <Text variant="caption" color={c.textMuted}>Translated · {item.body}</Text>}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
      {!hideInput && <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={placeholder}
          placeholderTextColor={c.textMuted}
          maxLength={300}
          onSubmitEditing={send}
          returnKeyType="send"
          accessibilityLabel="Chat message"
          style={{ flex: 1, minWidth: 0, height: 46, borderRadius: 23, paddingHorizontal: 18, backgroundColor: 'rgba(6,24,38,0.72)', color: c.text, fontFamily: fonts.regular, fontSize: 14 }}
        />
        {/* The send button appears once there's something to send; the keyboard's send key works too. */}
        {(draft.trim() || sending) && <Pressable
          onPress={send}
          disabled={sending || !draft.trim()}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}
        >
          {sending ? <ActivityIndicator color={c.primaryText} /> : <Ionicons name="send" size={18} color={c.primaryText} />}
        </Pressable>}
        {actions}
      </View>}

      <Sheet visible={!!selected} onClose={() => setSelected(null)} title={selected ? displayName(selected.sender) : undefined}>
        {selected && (
          <View style={{ gap: 8 }}>
            <Button title="Translate" variant="secondary" onPress={() => translate(selected)} />
            {canActOn(selected) && (
              <>
                <Button title="Mute until the live ends" variant="secondary" onPress={() => moderate(selected, 'mute')} />
                <Button title="Kick until the live ends" variant="secondary" onPress={() => confirmAction('Kick from the live?', `${displayName(selected.sender)} can't come back until this live ends.`, 'Kick', () => moderate(selected, 'kick'))} />
                <Button title="Block from room" variant="danger" onPress={() => confirmAction('Block from your room?', `${displayName(selected.sender)} can't come back until you unblock them in Creator Center.`, 'Block', () => moderate(selected, 'block'))} />
              </>
            )}
            {isHost && selected.sender_id !== hostId && <Button title="Make room admin" variant="secondary" onPress={() => makeAdmin(selected)} />}
            <Button title="Report message" variant="ghost" onPress={() => report(selected)} />
          </View>
        )}
      </Sheet>
    </KeyboardAvoidingView>
  );
}
