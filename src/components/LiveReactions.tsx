import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useSupabase } from '@/lib/supabase';
import { liveColors } from '@/lib/theme';

import { Text } from './ui';

// Likes (floating hearts) and "X joined" lines for a live room, sent over Supabase Realtime broadcast:
// display only, nothing is stored and nothing counts towards money or rankings.

// Brand colour, red and gold — no pink.
const HEART_COLORS = [liveColors.primary, liveColors.gradient[0], liveColors.live, liveColors.gold, liveColors.danger];
const MAX_HEARTS = 14;

type Heart = { id: number; color: string; drift: number };

export function useLiveReactions(roomId: string | undefined, myName: string | null, announceJoin: boolean) {
  const supabase = useSupabase();
  const [hearts, setHearts] = useState<Heart[]>([]);
  const [joined, setJoined] = useState<{ id: number; name: string } | null>(null);
  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const pendingLikes = useRef(0);
  const nextId = useRef(0);

  const addHearts = useCallback((n: number) => {
    setHearts((h) => {
      const add = Array.from({ length: Math.min(n, 4) }, () => ({
        id: nextId.current++,
        color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
        drift: Math.round((Math.random() - 0.5) * 50),
      }));
      return [...h, ...add].slice(-MAX_HEARTS);
    });
  }, []);

  useEffect(() => {
    if (!roomId) return;
    const ch = supabase.channel(`live-reactions:${roomId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'like' }, ({ payload }) => addHearts(Math.max(1, Math.min(Number(payload?.n) || 1, 4))))
      .on('broadcast', { event: 'joined' }, ({ payload }) => {
        const name = typeof payload?.name === 'string' ? payload.name.slice(0, 30) : '';
        if (name) setJoined({ id: nextId.current++, name });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && announceJoin && myName) void ch.send({ type: 'broadcast', event: 'joined', payload: { name: myName } });
      });
    channel.current = ch;
    // Taps are sent at most twice a second, however fast someone taps.
    const flush = setInterval(() => {
      if (pendingLikes.current > 0) {
        void ch.send({ type: 'broadcast', event: 'like', payload: { n: Math.min(pendingLikes.current, 4) } });
        pendingLikes.current = 0;
      }
    }, 500);
    return () => {
      clearInterval(flush);
      channel.current = null;
      void supabase.removeChannel(ch);
    };
    // Join is announced once per room; a name change mid-live doesn't re-announce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, supabase, addHearts]);

  // The "joined" line fades after a few seconds.
  useEffect(() => {
    if (!joined) return;
    const t = setTimeout(() => setJoined((j) => (j?.id === joined.id ? null : j)), 3500);
    return () => clearTimeout(t);
  }, [joined]);

  const like = useCallback(() => {
    pendingLikes.current += 1;
    addHearts(1);
  }, [addHearts]);
  const removeHeart = useCallback((id: number) => setHearts((h) => h.filter((x) => x.id !== id)), []);

  return { hearts, joined, like, removeHeart };
}

/** Hearts rising up the right side of the video. */
/**
 * Floating hearts are switched off app-wide (owner, 8 Nov 2026: no bubbles). Likes still count; this
 * only clears each heart at once so none pile up in memory. Kept as a component so screens don't change.
 */
export function FloatingHearts({ hearts, onDone, bottom }: { hearts: Heart[]; onDone: (id: number) => void; bottom: number }) {
  useEffect(() => { hearts.forEach((h) => onDone(h.id)); }, [hearts, onDone]);
  return null;
}

/** "Name joined" line above the chat. */
export function JoinedLine({ joined }: { joined: { id: number; name: string } | null }) {
  if (!joined) return null;
  return (
    <View key={joined.id} accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(56,189,248,0.38)' }}>
      <Ionicons name="sparkles" size={12} color="#FDE68A" />
      <Text variant="caption" color="#fff" style={{ fontWeight: '600' }}>{joined.name} joined the live</Text>
    </View>
  );
}
