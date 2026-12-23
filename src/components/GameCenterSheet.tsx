import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Row, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { rpc } from '@/lib/api';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { PAYOUT, XYZ_CURRENCY, XYZ_LABEL, XYZ_RULES, type XyzState } from '@/lib/xyz';

const XYZ_GRADIENT = ['#0EA5E9', '#2563EB', '#0EA5E9'] as const;
const LETTER_COLORS = ['#0EA5E9', '#2563EB', '#0EA5E9'];
const CURRENCY_ICON = XYZ_CURRENCY === 'diamonds' ? 'diamond' : 'sparkles';

/**
 * Live room → Games (Figma "Live room · Game Center", 5 Nov 2026): the list of games a viewer can open
 * over the live. X · Y · Z is the first; the "Soon" tiles keep a place for more. Real diamonds on web,
 * free game points on the native app (owner, 23 Dec 2026 — see lib/xyz.ts).
 */
export function GameCenterSheet({ visible, onClose, onPlayXyz }: { visible: boolean; onClose: () => void; onPlayXyz: () => void }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  // Points and the current round for the card; the game itself loads its own state when opened.
  const state = useAsync(async () => (visible ? rpc<XyzState>(supabase, 'xyz_state') : null), [visible]);
  const s = state.data;
  const secs = s && s.phase === 'pick' ? Math.max(0, Math.ceil((new Date(s.picks_close_at).getTime() - new Date(s.now).getTime()) / 1000)) : null;

  return (
    <Sheet visible={visible} onClose={onClose} tone="live">
      <Row gap={10} style={{ justifyContent: 'space-between' }}>
        <Row gap={8}>
          <Ionicons name="game-controller-outline" size={24} color={c.text} />
          <Text variant="h2">Game Center</Text>
        </Row>
        {s ? (
          <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 15, backgroundColor: 'rgba(251,191,36,0.15)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.5)' }}
            accessibilityLabel={`${(XYZ_CURRENCY === 'diamonds' ? s.diamonds ?? s.points : s.points).toLocaleString()} ${XYZ_LABEL.toLowerCase()}`}>
            <Row gap={4}>
              <Ionicons name={CURRENCY_ICON} size={12} color="#7DD3FC" />
              <Text variant="caption" color="#FCD34D" style={{ fontWeight: '700' }}>{(XYZ_CURRENCY === 'diamonds' ? s.diamonds ?? s.points : s.points).toLocaleString()} {XYZ_LABEL.toLowerCase()}</Text>
            </Row>
          </View>
        ) : state.loading ? <ActivityIndicator color={c.primary} /> : null}
      </Row>

      <Pressable onPress={onPlayXyz} accessibilityRole="button" accessibilityLabel="Play X Y Z" style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
        <LinearGradient colors={XYZ_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 22, padding: 14, flexDirection: 'row', gap: 14 }}>
          <View style={{ width: 96, height: 96, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.22)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
            {['X', 'Y', 'Z'].map((l, i) => (
              <View key={l} style={{ width: 26, height: 38, borderRadius: 5, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: `${(i - 1) * 8}deg` }] }}>
                <Text style={{ fontWeight: '800', fontSize: 17 }} color={LETTER_COLORS[i]}>{l}</Text>
              </View>
            ))}
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text variant="h3" color="#fff">X · Y · Z</Text>
            <Text variant="caption" color="rgba(255,255,255,0.9)">{`Pick a side in 30 s. Best 3-card hand wins ${PAYOUT}×.`}</Text>
            <Row gap={8} style={{ justifyContent: 'space-between', marginTop: 'auto' }}>
              <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.25)' }}>
                <Text variant="caption" color="#fff" style={{ fontSize: 10, fontWeight: '700' }}>
                  {secs !== null ? `● Picks close in ${secs} s` : '● New round every 40 s'}
                </Text>
              </View>
              <View style={{ paddingHorizontal: 16, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.9)' }}>
                <Text color="#1E40AF" style={{ fontWeight: '800' }}>Play</Text>
              </View>
            </Row>
          </View>
        </LinearGradient>
      </Pressable>

      <Row gap={10}>
        {[['dice-outline', 'More games'], ['albums-outline', 'Coming soon']].map(([icon, label]) => (
          <View key={label} accessibilityLabel={`${label}, not available yet`}
            style={{ flex: 1, height: 84, borderRadius: 18, padding: 14, justifyContent: 'space-between', borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.04)' }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Ionicons name={icon as 'dice-outline'} size={22} color={c.textMuted} />
              <Text variant="caption" faint style={{ fontWeight: '700' }}>Soon</Text>
            </Row>
            <Text muted style={{ fontWeight: '700' }}>{label}</Text>
          </View>
        ))}
      </Row>

      <Text variant="caption" muted style={{ textAlign: 'center' }}>
        {XYZ_CURRENCY === 'diamonds'
          ? 'Played with your real diamonds: bets leave your wallet and wins come back to it. 18+ only.'
          : "Played with free game points — they can't be bought, gifted, withdrawn or swapped for anything. 18+ only."}
      </Text>
      <Pressable onPress={() => Alert.alert('How to play', XYZ_RULES)} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}>
        <Text color={c.primary} style={{ fontWeight: '700' }}>How to play</Text>
      </Pressable>
    </Sheet>
  );
}
