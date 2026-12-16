import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import * as Linking from 'expo-linking';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FadeIn, PressScale } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Row, Text, VerifiedTick } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { U } from '@/lib/brand';
import { showResellers } from '@/lib/env';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, ForceDark } from '@/lib/theme';

type Reseller = { user_number: number; display_name: string; avatar_url: string | null; whatsapp: string; note: string | null; discount_pct: number };

const BG = '#020617';
const MINT = '#5EEAD4';
const MUTED = '#94A3B8';
const GLASS = { backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' } as const;

/**
 * JazzCash & Easypaisa (owner's pick RS3 "Dark glass", 21 Nov 2026), opened from the wallet banner.
 * Users pay an official reseller with JazzCash or Easypaisa and get diamonds at a discount. The
 * payment and the diamonds are between the user and the reseller; the app only lists them.
 */
export default function ResellersScreen() {
  return (
    <ForceDark.Provider value>
      <Resellers />
    </ForceDark.Provider>
  );
}

function Resellers() {
  const supabase = useSupabase();
  const offline = useOffline();
  const { profile } = useProfile();
  const [copied, setCopied] = useState(false);
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.rpc('list_resellers');
    if (error) throw error;
    return (data ?? []) as Reseller[];
  }, []);

  const topDiscount = Math.max(0, ...(data ?? []).map((r) => r.discount_pct));
  const myId = profile?.user_number ? String(profile.user_number) : '';

  const contact = async (r: Reseller) => {
    const text = `Hi, I want to buy Zynalive ${U.spend} with JazzCash/Easypaisa. My Zynalive ID is ${myId}.`;
    const url = `https://wa.me/${r.whatsapp}?text=${encodeURIComponent(text)}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('WhatsApp not available', `Message ${r.display_name} on +${r.whatsapp}.`);
    }
  };

  const copyId = async () => {
    if (!myId) return;
    try {
      await Clipboard.setStringAsync(myId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      Alert.alert('Your Zynalive ID', myId);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <Stack.Screen options={{ title: 'JazzCash & Easypaisa', headerStyle: { backgroundColor: '#0B1220' }, headerTintColor: '#FFFFFF', headerShadowVisible: false }} />
      <StatusBar style="light" />
      <LinearGradient colors={['#0B1220', BG]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
        {!showResellers ? (
          <StateView state={{ kind: 'disabled', title: 'Not available in this app', body: `Buy ${U.spend} in the Wallet.` }} />
        ) : (
          <StateView
            state={resolveState({
              offline, loading, error, data, onRetry: reload,
              isEmpty: (d) => d.length === 0,
              empty: { title: 'No resellers yet', body: `Buy ${U.spend} in the Wallet, or check back soon.` },
            })}
          >
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
              <FadeIn style={{ alignItems: 'center', gap: 6, paddingVertical: 10 }}>
                <Row gap={10}>
                  {([['JazzCash', '#DC2626'], ['Easypaisa', '#16A34A']] as const).map(([name, color]) => (
                    <Row key={name} gap={5} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, ...GLASS }}>
                      <Ionicons name="phone-portrait" size={13} color={color} />
                      <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 12 }}>{name}</Text>
                    </Row>
                  ))}
                </Row>
                <Text accessibilityRole="header" color={MINT} style={{ fontFamily: fonts.display, fontSize: 46, lineHeight: 54 }}>
                  {topDiscount > 0 ? `${topDiscount}% OFF` : 'Pay locally'}
                </Text>
                <Text color="#CBD5E1">with official resellers</Text>
              </FadeIn>

              {/* Your ID: the reseller needs it to send the diamonds; it is also put in the WhatsApp message. */}
              <Row gap={10} style={{ padding: 14, borderRadius: 16, ...GLASS }}>
                <View style={{ flex: 1 }}>
                  <Text variant="caption" color={MUTED} style={{ fontFamily: fonts.bold }}>Your Zynalive ID</Text>
                  <Text selectable color="#FFFFFF" style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 28 }}>{myId || '—'}</Text>
                  <Text variant="caption" color={MUTED}>Send this to the reseller</Text>
                </View>
                {!!myId && (
                  <PressScale onPress={copyId} accessibilityRole="button" accessibilityLabel={copied ? 'ID copied' : 'Copy your ID'} scaleTo={0.95}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: 'rgba(94,234,212,0.14)' }}>
                    <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color={MINT} />
                    <Text color={MINT} style={{ fontFamily: fonts.bold, fontSize: 12 }}>{copied ? 'Copied' : 'Copy'}</Text>
                  </PressScale>
                )}
              </Row>

              {(data ?? []).map((r) => (
                <View key={r.user_number} style={{ padding: 14, borderRadius: 18, gap: 12, ...GLASS }}>
                  <Row gap={10}>
                    <Avatar uri={r.avatar_url} name={r.display_name} size={44} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Row gap={5}>
                        <Text color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 15, flexShrink: 1 }} numberOfLines={1}>{r.display_name}</Text>
                        <VerifiedTick size={15} label="Official reseller" />
                      </Row>
                      <Text variant="caption" color={MUTED} numberOfLines={2}>ID {r.user_number}{r.note ? ` · ${r.note}` : ''}</Text>
                    </View>
                    {r.discount_pct > 0 && (
                      <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: MINT }}>
                        <Text color="#042F2E" style={{ fontFamily: fonts.bold, fontSize: 11 }}>{r.discount_pct}% off</Text>
                      </View>
                    )}
                  </Row>
                  {/* WhatsApp green, so it reads as "opens WhatsApp". */}
                  <PressScale onPress={() => contact(r)} disabled={offline} accessibilityRole="button" accessibilityLabel={`Message ${r.display_name} on WhatsApp`} scaleTo={0.98}
                    style={{ borderRadius: 24, overflow: 'hidden', opacity: offline ? 0.5 : 1 }}>
                    <LinearGradient colors={['#25D366', '#14B8A6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                      <Ionicons name="logo-whatsapp" size={20} color="#04210F" />
                      <Text color="#04210F" style={{ fontFamily: fonts.bold, fontSize: 15 }}>WhatsApp</Text>
                    </LinearGradient>
                  </PressScale>
                </View>
              ))}

              <Row gap={8} style={{ padding: 12, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.12)' }}>
                <Ionicons name="shield-checkmark" size={18} color="#F59E0B" />
                <Text variant="caption" color="#FDE68A" style={{ flex: 1 }}>
                  Only pay the resellers listed here, and check the reseller&apos;s ID before you pay. Zynalive never asks for your password or OTP.
                </Text>
              </Row>
            </ScrollView>
          </StateView>
        )}
      </SafeAreaView>
    </View>
  );
}
