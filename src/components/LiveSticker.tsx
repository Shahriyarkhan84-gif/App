import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { useState } from 'react';
import { View } from 'react-native';

import { useAsync, useRealtime } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';

import { Pop } from './Motion';

/**
 * The sticker the host put on their live (Host tools → Sticker). Read separately from the room (so a
 * server without the column still works) and kept current by realtime.
 */
export function useLiveSticker(roomId: string | undefined) {
  const supabase = useSupabase();
  const [live, setLive] = useState<{ room: string; sticker: string | null } | null>(null);
  const first = useAsync(async () => {
    if (!roomId) return null;
    const { data, error } = await supabase.from('rooms').select('sticker').eq('id', roomId).maybeSingle();
    return error ? null : ((data as { sticker?: string | null } | null)?.sticker ?? null);
  }, [roomId]);
  useRealtime('rooms', roomId ? `id=eq.${roomId}` : undefined, (p) => {
    const next = p.new as { sticker?: string | null };
    if (roomId && 'sticker' in next) setLive({ room: roomId, sticker: next.sticker ?? null });
  }, !!roomId);
  return live && live.room === roomId ? live.sticker : first.data ?? null;
}

type IconName = ComponentProps<typeof Ionicons>['name'];
// Stored sticker keys (rooms.sticker allows these characters) drawn as real icons, never emoji
// (owner, 19 Nov). Unknown keys fall back to a star.
const STICKER_ICONS: Record<string, { icon: IconName; color: string }> = {
  '\u{1F338}': { icon: 'flower', color: '#93C5FD' },
  '\u2728': { icon: 'sparkles', color: '#FDE68A' },
  '\u{1F496}': { icon: 'heart', color: '#3B82F6' },
  '\u{1F389}': { icon: 'gift', color: '#FFC24B' },
  '\u{1F451}': { icon: 'trophy', color: '#FFC24B' },
  '\u{1F525}': { icon: 'flame', color: '#F59E0B' },
  '\u{1F3B5}': { icon: 'musical-notes', color: '#7DD3FC' },
  '\u2615': { icon: 'cafe', color: '#D6A15A' },
  '\u{1F319}': { icon: 'moon', color: '#FDE68A' },
  '\u{1F308}': { icon: 'color-palette', color: '#7DD3FC' },
  '\u{1F382}': { icon: 'gift-outline', color: '#FFC24B' },
  '\u{1F1F5}\u{1F1F0}': { icon: 'flag', color: '#22C55E' },
};

/** The sticker in the top-right corner of the video. */
export function LiveSticker({ sticker, top }: { sticker: string | null; top: number }) {
  if (!sticker) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', right: 14, top }} accessibilityLabel="Sticker">
      <Pop key={sticker} from={0.3}>
        <Ionicons name={(STICKER_ICONS[sticker] ?? { icon: 'star' }).icon} size={54} color={(STICKER_ICONS[sticker] ?? { color: '#FFC24B' }).color} />
      </Pop>
    </View>
  );
}
