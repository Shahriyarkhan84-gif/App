import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Linking, Modal, Pressable, View } from 'react-native';

import { Avatar, LogoMark, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { useAsync } from '@/lib/hooks';
import { shareMessage } from '@/lib/share';
import { slipDate, slipReference, slipText, type SlipEntry, type SlipSender } from '@/lib/slip';
import { useSupabase } from '@/lib/supabase';

// Blue glass ticket (no purple or pink, owner 7 Nov).
const CARD = ['#2563EB', '#0E3A8C', '#081A40'] as const;
// Matches the dark backdrop so the ticket notches look cut out.
const NOTCH = '#06080E';

/** Barcode bar widths made from the reference, so each slip's barcode is its own (decoration only). */
function barcode(ref: string): number[] {
  const bars: number[] = [];
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    bars.push(1 + (code % 3), 1 + ((code >> 2) % 2), 1 + ((code >> 1) % 3));
  }
  return bars;
}

/**
 * Confirmation slip for a reseller's diamond transfer, design B · Blue glass ticket (Figma "Reseller slip —
 * new options", picked 18 Nov 2026, without the diamond picture): the buyer on top, the amount with a
 * Delivered tag, ticket notches, date · reference · reseller, and a barcode of the reference. Built only
 * from the server's record of the transfer (the reference is that entry), so it always matches a real
 * transfer; no hand-typed amounts.
 */
export function TransferSlip({ entry, sender, onClose }: { entry: SlipEntry | null; sender: SlipSender; onClose: () => void }) {
  const supabase = useSupabase();
  const buyer = useAsync(async () => {
    if (!entry?.recipient_number) return null;
    const r = await supabase.from('profiles').select('avatar_url').eq('user_number', entry.recipient_number).maybeSingle();
    return (r.data as { avatar_url: string | null } | null)?.avatar_url ?? null;
  }, [entry?.recipient_number]);
  if (!entry) return null;
  // WhatsApp with the slip text filled in; any other share sheet if WhatsApp can't be opened.
  const shareToWhatsApp = () => {
    const text = slipText(entry, sender, brand.name);
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`).catch(() => void shareMessage(text));
  };
  const amount = Math.abs(entry.delta).toLocaleString();
  const reference = slipReference(entry.id);
  const strip: [string, string][] = [
    ['Date', slipDate(entry.created_at)],
    ['Reference', reference],
    ['From reseller', `${sender.name} · ${sender.number}`],
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(5,7,13,0.92)', justifyContent: 'center', padding: 20 }}>
        <Pressable onPress={() => {}} style={{ maxWidth: 380, width: '100%', alignSelf: 'center', gap: 14 }}>
          <LinearGradient colors={CARD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ borderRadius: 28, padding: 18, gap: 14, boxShadow: '0 0 30px rgba(59,142,240,0.45)' }}
            accessibilityLabel={`Confirmation slip: ${entry.recipient_name ?? 'buyer'} received ${amount} diamonds`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <LogoMark size={28} />
                <Text color="#fff" style={{ fontWeight: '800', fontSize: 18 }}>{brand.name.toLowerCase()}</Text>
              </View>
              <Text color="#BFE3FF" style={{ fontWeight: '800', fontSize: 10, letterSpacing: 1.2 }}>OFFICIAL RESELLER</Text>
            </View>

            {/* Buyer */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' }}>
              <View>
                <View style={{ borderRadius: 37, borderWidth: 3, borderColor: '#fff' }}>
                  <Avatar uri={buyer.data ?? null} name={entry.recipient_name} size={62} />
                </View>
                <View style={{ position: 'absolute', right: -2, bottom: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: '#10B981', borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="checkmark" size={13} color="#fff" />
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text color="#BFE3FF" variant="caption" style={{ fontWeight: '600' }}>Sent to</Text>
                <Text color="#fff" style={{ fontWeight: '800', fontSize: 17 }} numberOfLines={1}>{entry.recipient_name ?? 'Buyer'}</Text>
                {entry.recipient_number ? <Text color="#DCEBFF" variant="caption">ID {entry.recipient_number}</Text> : null}
              </View>
            </View>

            {/* Amount */}
            <View style={{ gap: 6 }}>
              <Text color="#BFE3FF" style={{ fontWeight: '600', fontSize: 13 }}>Diamonds received</Text>
              <Text color="#fff" style={{ fontSize: 42, lineHeight: 52, fontWeight: '800' }} adjustsFontSizeToFit numberOfLines={1}>{amount}</Text>
              <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#10B981', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 5 }}>
                <Ionicons name="checkmark" size={14} color="#fff" />
                <Text color="#fff" variant="caption" style={{ fontWeight: '800' }}>Delivered</Text>
              </View>
            </View>

            {/* Ticket tear: notches on both edges and a dotted line */}
            <View style={{ height: 28, justifyContent: 'center', marginHorizontal: -18 }}>
              <View style={{ position: 'absolute', left: -14, width: 28, height: 28, borderRadius: 14, backgroundColor: NOTCH }} />
              <View style={{ position: 'absolute', right: -14, width: 28, height: 28, borderRadius: 14, backgroundColor: NOTCH }} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 24, overflow: 'hidden' }}>
                {Array.from({ length: 26 }, (_, i) => <View key={i} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' }} />)}
              </View>
            </View>

            {/* Details */}
            <View style={{ backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 4 }}>
              {strip.map(([k, v], i) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.12)' }}>
                  <Text variant="caption" color="#BFE3FF">{k}</Text>
                  <Text selectable variant="caption" color="#fff" style={{ fontWeight: '800', flexShrink: 1, textAlign: 'right' }}>{v}</Text>
                </View>
              ))}
            </View>

            {/* Barcode of the reference */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible={false} importantForAccessibility="no-hide-descendants">
              <View style={{ flex: 1, height: 36, flexDirection: 'row', gap: 2, overflow: 'hidden' }}>
                {barcode(reference + reference).map((w, i) => <View key={i} style={{ width: w, height: 36, backgroundColor: 'rgba(255,255,255,0.85)' }} />)}
              </View>
              <Text color="#DCEBFF" variant="caption" style={{ fontWeight: '800', fontSize: 11 }}>{reference}</Text>
            </View>
          </LinearGradient>

          <Pressable onPress={shareToWhatsApp} accessibilityRole="button"
            style={{ backgroundColor: '#fff', borderRadius: 26, paddingVertical: 15, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
            <Ionicons name="logo-whatsapp" size={20} color="#16A34A" />
            <Text color="#0B1024" style={{ fontWeight: '800', fontSize: 15 }}>Share to WhatsApp</Text>
          </Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" style={{ alignSelf: 'center', padding: 8 }}>
            <Text color="rgba(255,255,255,0.85)" style={{ fontWeight: '800' }}>Done</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
