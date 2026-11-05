import { LinearGradient } from 'expo-linear-gradient';
import { Modal, Pressable, View } from 'react-native';

import { Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { shareMessage } from '@/lib/share';
import { slipRows, slipText, type SlipEntry, type SlipSender } from '@/lib/slip';
import { useTheme } from '@/lib/theme';

const INK = '#0B1024';
const MUTED = '#64748B';

/**
 * Confirmation slip for a reseller's diamond transfer (Figma "Reseller · confirmation slip"). Built only
 * from the server's record of the transfer (the reference is that entry), so it always matches a real
 * transfer; there are no hand-typed amounts or prices on it.
 */
export function TransferSlip({ entry, sender, onClose }: { entry: SlipEntry | null; sender: SlipSender; onClose: () => void }) {
  const { c } = useTheme();
  if (!entry) return null;
  const rows = slipRows(entry, sender);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 }}>
        <Pressable onPress={() => {}} style={{ maxWidth: 380, width: '100%', alignSelf: 'center' }}>
          <View style={{ borderRadius: 26, overflow: 'hidden', backgroundColor: '#fff' }} accessibilityLabel="Confirmation slip">
            <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ alignItems: 'center', paddingVertical: 22, gap: 6 }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' }}>
                <Text color="#fff" style={{ fontSize: 28, fontWeight: '800' }}>✓</Text>
              </View>
              <Text color="rgba(255,255,255,0.9)" style={{ fontWeight: '600' }}>Diamonds sent</Text>
              <Text color="#fff" style={{ fontSize: 32, fontWeight: '800' }}>◆ {Math.abs(entry.delta).toLocaleString()}</Text>
            </LinearGradient>
            {/* Ticket edge */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -6, paddingHorizontal: 4 }}>
              {Array.from({ length: 16 }, (_, i) => <View key={i} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#fff' }} />)}
            </View>
            <View style={{ paddingHorizontal: 20, paddingTop: 6 }}>
              {rows.map(([k, v], i) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 13, borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderBottomColor: '#E2E8F0' }}>
                  <Text color={MUTED}>{k}</Text>
                  <Text selectable color={k === 'Diamonds' ? '#7C3AED' : k === 'Status' ? '#059669' : INK} style={{ fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>{v}</Text>
                </View>
              ))}
              <Text variant="caption" color={MUTED} style={{ textAlign: 'center', marginTop: 10 }}>
                {`The diamonds are already in the buyer’s wallet. ${brand.name} never asks for payment inside chats.`}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14, marginBottom: 18 }}>
                <Pressable onPress={() => void shareMessage(slipText(entry, sender, brand.name))} accessibilityRole="button" style={{ flex: 1 }}>
                  <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 20, paddingVertical: 11, alignItems: 'center' }}>
                    <Text color="#fff" style={{ fontWeight: '800' }}>Share slip</Text>
                  </LinearGradient>
                </Pressable>
                <Pressable onPress={onClose} accessibilityRole="button" style={{ flex: 1, borderRadius: 20, paddingVertical: 11, alignItems: 'center', backgroundColor: '#F1F5F9' }}>
                  <Text color={INK} style={{ fontWeight: '800' }}>Done</Text>
                </Pressable>
              </View>
            </View>
          </View>
          <Text variant="caption" color="rgba(255,255,255,0.7)" style={{ textAlign: 'center', marginTop: 10 }}>{brand.name.toLowerCase()} · official reseller</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
