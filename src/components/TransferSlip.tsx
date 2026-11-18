import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Linking, Modal, Pressable, View } from 'react-native';

import { Avatar, LogoMark, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import { useAsync } from '@/lib/hooks';
import { shareMessage } from '@/lib/share';
import { slipDate, slipReference, slipText, type SlipEntry, type SlipSender } from '@/lib/slip';
import { useSupabase } from '@/lib/supabase';

// The logo's teal-to-blue (no purple or pink, owner 7 Nov).
const CARD = ['#2DD4BF', '#0EA5E9', '#1D4ED8'] as const;

/**
 * Confirmation slip for a reseller's diamond transfer, design C · Share card (Figma "Reseller slip ·
 * 3 options", picked 5 Nov 2026): a colourful card made for WhatsApp with the buyer's photo and a
 * verified seal, the amount, and date · reference · reseller. Built only from the server's record of the
 * transfer (the reference is that entry), so it always matches a real transfer; no hand-typed amounts.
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
  const strip: [string, string][] = [
    ['Date', slipDate(entry.created_at)],
    ['Reference', slipReference(entry.id)],
    ['From reseller', `${sender.name} · ${sender.number}`],
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(5,7,13,0.88)', justifyContent: 'center', padding: 20 }}>
        <Pressable onPress={() => {}} style={{ maxWidth: 380, width: '100%', alignSelf: 'center', gap: 14 }}>
          <LinearGradient colors={CARD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 28, padding: 18, gap: 6 }} accessibilityLabel={`Confirmation slip: ${entry.recipient_name ?? 'buyer'} received ${amount} diamonds`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <LogoMark size={28} />
                <Text color="#fff" style={{ fontWeight: '800', fontSize: 18 }}>{brand.name.toLowerCase()}</Text>
              </View>
              <Text color="rgba(255,255,255,0.85)" style={{ fontWeight: '800', fontSize: 11, letterSpacing: 0.6 }}>OFFICIAL RESELLER</Text>
            </View>
            <View style={{ alignItems: 'center', marginTop: 8 }}>
              <View>
                <View style={{ borderRadius: 44, borderWidth: 3, borderColor: '#fff' }}>
                  <Avatar uri={buyer.data ?? null} name={entry.recipient_name} size={80} />
                </View>
                <View style={{ position: 'absolute', right: -2, bottom: 2, width: 26, height: 26, borderRadius: 13, backgroundColor: '#10B981', borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="checkmark" size={15} color="#fff" />
                </View>
              </View>
              <Text color="#fff" style={{ fontWeight: '800', fontSize: 18, marginTop: 10 }} numberOfLines={1}>{entry.recipient_name ?? 'Buyer'}</Text>
              {entry.recipient_number ? <Text color="rgba(255,255,255,0.8)" variant="caption">ID {entry.recipient_number}</Text> : null}
              <Text color="rgba(255,255,255,0.85)" style={{ fontWeight: '600', marginTop: 14 }}>received</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' }}>
                <Ionicons name="diamond" size={30} color="#fff" />
                <Text color="#fff" style={{ fontSize: 42, lineHeight: 52, fontWeight: '800', flexShrink: 1 }} adjustsFontSizeToFit numberOfLines={1}>{amount}</Text>
              </View>
            </View>
            <View style={{ backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 6, marginTop: 10 }}>
              {strip.map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9 }}>
                  <Text variant="caption" color="rgba(255,255,255,0.75)">{k}</Text>
                  <Text selectable variant="caption" color="#fff" style={{ fontWeight: '800', flexShrink: 1, textAlign: 'right' }}>{v}</Text>
                </View>
              ))}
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
