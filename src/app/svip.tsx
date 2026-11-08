import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@clerk/clerk-expo';
import { LinearGradient } from 'expo-linear-gradient';
import * as Linking from 'expo-linking';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ComponentProps } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tapHaptic } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Row, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { invokeFn } from '@/lib/api';
import { canPayOutsideStore } from '@/lib/env';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { formatMoney } from '@/lib/types';
import { useSupabase } from '@/lib/supabase';
import { fonts } from '@/lib/theme';

type Icon = ComponentProps<typeof Ionicons>['name'];
type TierKey = 'vip' | 'super' | 'diamond';

// Figma "SVIP & VIP" (renamed VIP, 7 Nov): three monthly tiers, each with its own colours, and 12 privileges
// (VIP 6, Super VIP 9, Diamond VIP 12).
const TIERS: { key: TierKey; name: string; tag: string; colors: [string, string]; glow: string; bg: string; count: number }[] = [
  { key: 'vip', name: 'VIP', tag: 'Start here', colors: ['#38BDF8', '#2563EB'], glow: 'rgba(29,78,216,0.55)', bg: '#060B1F', count: 6 },
  { key: 'super', name: 'Super VIP', tag: 'Most chosen', colors: ['#FBBF24', '#EA580C'], glow: 'rgba(180,83,9,0.5)', bg: '#140A05', count: 9 },
  { key: 'diamond', name: 'Diamond VIP', tag: 'Everything', colors: ['#94A3B8', '#334155'], glow: 'rgba(148,163,184,0.4)', bg: '#0D1014', count: 12 },
];

const PRIVILEGES: { icon: Icon; title: string; sub: string; about: string }[] = [
  { icon: 'star-outline', title: 'VIP badge', sub: 'In chat & profile', about: 'A badge in your tier colour next to your name in chat, on your profile and in the viewer list.' },
  { icon: 'text-outline', title: 'Coloured name', sub: 'Tier colour', about: 'Your name shows in your tier colour in live chat, so hosts notice you.' },
  { icon: 'aperture-outline', title: 'VIP frame', sub: 'Profile photo', about: 'A VIP frame around your profile photo everywhere it shows.' },
  { icon: 'chatbox-ellipses-outline', title: 'Chat bubble', sub: 'Exclusive style', about: 'Your live chat messages use an exclusive VIP bubble style.' },
  { icon: 'language-outline', title: 'Live translation', sub: 'Any chat message', about: 'Translate any chat message into your language with one tap.' },
  { icon: 'headset-outline', title: 'Priority support', sub: 'Front of the queue', about: 'Your support requests go to the front of the queue.' },
  { icon: 'rocket-outline', title: 'Entrance effect', sub: 'When you join', about: 'A short effect plays in the room when you join a live.' },
  { icon: 'gift-outline', title: 'VIP gifts', sub: 'Only VIPs send', about: 'Send special gifts that only VIP members can send.' },
  { icon: 'ribbon-outline', title: 'Party crown seat', sub: 'Seat priority', about: 'Priority for seats in party rooms, marked with a crown.' },
  { icon: 'eye-off-outline', title: 'Invisible visitor', sub: 'Watch quietly', about: 'Visit profiles and watch lives without showing up in visitor lists.' },
  { icon: 'shield-outline', title: 'Hide spend level', sub: 'Your choice', about: 'Choose whether others can see how much you have spent.' },
  { icon: 'card-outline', title: 'Profile card', sub: 'Exclusive design', about: 'An exclusive design for the card people see when they tap your name.' },
];

type Plans = { currency: string } & Partial<Record<TierKey, number | null>>;
type Membership = { tier: TierKey; status: string; current_period_end: string | null } | null;

/** VIP membership: monthly tiers bought through Stripe (Figma "VIP pages · 3 options", picked A · Tier tabs, 7 Nov): tier tabs, tier card with price, privileges grid (tap one for details), and a My VIP card for members. */
export default function SvipMembershipScreen() {
  const supabase = useSupabase();
  const { userId } = useAuth();
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tier?: string }>();
  const [picked, setPicked] = useState<TierKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [about, setAbout] = useState<number | null>(null);

  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [plans, me] = await Promise.all([
      supabase.from('platform_settings').select('value').eq('key', 'vip_plans').maybeSingle(),
      supabase.from('vip_memberships').select('tier,status,current_period_end').eq('user_id', userId!).maybeSingle(),
    ]);
    if (plans.error) throw plans.error;
    return { plans: ((plans.data?.value ?? { currency: 'pkr' }) as Plans), me: (me.data ?? null) as Membership };
  }, [userId], 'vip');

  const me = data?.me ?? null;
  const active = !!me && (me.status === 'active' || me.status === 'past_due') && (!me.current_period_end || new Date(me.current_period_end) > new Date());
  const startKey: TierKey = (picked ?? (TIERS.some((t) => t.key === params.tier) ? (params.tier as TierKey) : null) ?? (active ? me!.tier : 'vip'));
  const tier = TIERS.find((t) => t.key === startKey) ?? TIERS[0];
  const price = data?.plans[tier.key];
  const onSale = typeof price === 'number' && price > 0;
  const mine = active && me!.tier === tier.key;

  const open = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const returnTo = Linking.createURL('/checkout-return');
      const { url } = await invokeFn<{ url: string }>(supabase, 'vip', { ...body, returnTo });
      if (Platform.OS === 'web') window.location.assign(url);
      else {
        await WebBrowser.openAuthSessionAsync(url, returnTo);
        // Stripe tells the server by webhook; check again a few times so the screen catches up.
        for (const wait of [0, 3000, 8000]) {
          if (wait) await new Promise((r) => setTimeout(r, wait));
          reload();
        }
      }
    } catch (e) {
      Alert.alert('VIP', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const cta = active
    ? { label: 'Manage or cancel', onPress: () => void open({ action: 'portal' }), disabled: false }
    : onSale && !canPayOutsideStore
      ? { label: `${tier.name} · not available in this app yet`, onPress: () => {}, disabled: true }
      : onSale
      ? { label: `Get ${tier.name} · ${formatMoney(price as number, data?.plans.currency ?? 'pkr')}/month`, onPress: () => void open({ action: 'checkout', tier: tier.key }), disabled: false }
      : { label: `${tier.name} · coming soon`, onPress: () => {}, disabled: true };

  return (
    <View style={{ flex: 1, backgroundColor: tier.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      <View pointerEvents="none" style={{ position: 'absolute', top: -170, left: -40, right: -40, height: 330, borderRadius: 200, backgroundColor: tier.glow }} />

      {/* Header: back, tier tabs */}
      <Row style={{ paddingTop: insets.top + 6, paddingHorizontal: 10, gap: 6 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} style={{ width: 36, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color="#fff" />
        </Pressable>
        <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', gap: 16 }}>
          {TIERS.map((t) => {
            const on = t.key === tier.key;
            return (
              <Pressable key={t.key} onPress={() => { setPicked(t.key); tapHaptic(); }} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ alignItems: 'center', gap: 5, paddingVertical: 6 }}>
                <Text color="#fff" style={{ fontFamily: on ? fonts.brand : fonts.bold, fontSize: on ? 17 : 14, opacity: on ? 1 : 0.55 }}>{t.name}</Text>
                <LinearGradient colors={on ? t.colors : ['transparent', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: 18, height: 3, borderRadius: 2 }} />
              </Pressable>
            );
          })}
        </View>
      </Row>

      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          {/* Tier card */}
          <LinearGradient colors={tier.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ borderRadius: 24, padding: 20, gap: 8, overflow: 'hidden', shadowColor: tier.colors[1], shadowOpacity: 0.5, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } }}>
            <View pointerEvents="none" style={{ position: 'absolute', right: -60, top: -90, width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,255,255,0.14)' }} />
            <Row style={{ justifyContent: 'space-between' }}>
              <Row gap={8}>
                <Ionicons name="diamond-outline" size={26} color="#fff" />
                <Text color="#fff" style={{ fontFamily: fonts.brand, fontSize: 26 }}>{tier.name}</Text>
              </Row>
              <Text variant="caption" color="#fff" style={{ fontFamily: fonts.bold, opacity: 0.9 }}>
                {mine ? (me!.status === 'past_due' ? 'Payment due' : 'Active') : 'Not active'}
              </Text>
            </Row>
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.25)' }}>
              <Text variant="caption" color="#fff" style={{ fontFamily: fonts.bold, fontSize: 10 }}>{tier.tag}</Text>
            </View>
            {onSale && <Text color="#fff" style={{ fontFamily: fonts.bold, fontSize: 16 }}>{`${formatMoney(price as number, data?.plans.currency ?? 'pkr')} / month`}</Text>}
            <Text variant="caption" color="rgba(255,255,255,0.88)">
              {mine && me!.current_period_end ? `Renews ${new Date(me!.current_period_end).toLocaleDateString()}` : 'Monthly membership · cancel any time'}
            </Text>
          </LinearGradient>

          {/* My VIP (Figma "VIP pages", option A · 3): the member's plan, and where to change or cancel it. */}
          {mine && (
            <View style={{ borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 16, paddingVertical: 4 }}>
              {[
                ['Plan', tier.name],
                ['Status', me!.status === 'past_due' ? 'Payment due' : 'Active'],
                ...(onSale ? [['Price', `${formatMoney(price as number, data?.plans.currency ?? 'pkr')} / month`]] : []),
                ...(me!.current_period_end ? [['Next payment', new Date(me!.current_period_end).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })]] : []),
              ].map(([k, v]) => (
                <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: 11 }}>
                  <Text muted>{k}</Text>
                  <Text color="#fff" style={{ fontFamily: fonts.bold }}>{v}</Text>
                </Row>
              ))}
              <Pressable onPress={() => void open({ action: 'portal' })} disabled={busy || offline} accessibilityRole="button"
                style={{ marginVertical: 10, height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <Text color="#fff" style={{ fontFamily: fonts.bold }}>Change plan</Text>
              </Pressable>
              <Text variant="caption" muted style={{ textAlign: 'center', paddingBottom: 10 }}>
                {`Cancel any time in Manage or cancel.${me!.current_period_end ? ` You keep VIP until ${new Date(me!.current_period_end).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.` : ''}`}
              </Text>
            </View>
          )}

          <Row gap={10} style={{ justifyContent: 'center' }}>
            <LinearGradient colors={[tier.bg, tier.colors[0]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: 54, height: 1.5 }} />
            <Text color={tier.colors[0]} style={{ fontFamily: fonts.brand, fontSize: 17 }}>Privileges {tier.count}/{PRIVILEGES.length}</Text>
            <LinearGradient colors={[tier.colors[0], tier.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: 54, height: 1.5 }} />
          </Row>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {PRIVILEGES.map((pr, i) => {
              const on = i < tier.count;
              return (
                <Pressable key={pr.title} onPress={() => { setAbout(i); tapHaptic(); }} accessibilityRole="button" accessibilityLabel={`${pr.title}, ${on ? pr.sub : 'in a higher tier'}`}
                  style={{ width: '31.5%', flexGrow: 1, minHeight: 100, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, gap: 4, borderRadius: 18,
                    backgroundColor: on ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.035)', borderWidth: 1, borderColor: on ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)' }}>
                  {on ? (
                    <LinearGradient colors={tier.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={pr.icon} size={20} color="#fff" />
                    </LinearGradient>
                  ) : (
                    <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' }}>
                      <Ionicons name={pr.icon} size={20} color="#64748B" />
                    </View>
                  )}
                  <Text variant="label" color="#fff" numberOfLines={1} style={{ fontSize: 12, opacity: on ? 1 : 0.4 }}>{pr.title}</Text>
                  <Text variant="caption" color={on ? '#CBD5E1' : '#64748B'} numberOfLines={1} style={{ fontSize: 10 }}>{on ? pr.sub : 'Higher tier'}</Text>
                  {!on && <Ionicons name="lock-closed" size={11} color="#64748B" style={{ position: 'absolute', top: 8, right: 9 }} />}
                </Pressable>
              );
            })}
          </View>

          <Text variant="caption" color={tier.colors[0]} style={{ textAlign: 'center', opacity: 0.85 }}>
            One membership per person. Buying with extra accounts leads to a ban.
          </Text>
          {onSale && !active && canPayOutsideStore && (
            // Subscription disclosure (docs/legal/15-payments-subscriptions.md): price, renewal, cancellation.
            <Text variant="caption" muted style={{ textAlign: 'center' }}>
              {`${formatMoney(price as number, data?.plans.currency ?? 'pkr')} a month, charged to your card now and every month after until you cancel. Cancel any time in Manage or cancel: you keep VIP until the end of the month you paid for, and there are no refunds for part of a month except where the law requires. `}
              <Text variant="caption" color={tier.colors[0]} onPress={() => router.push('/terms')}>Terms</Text>
            </Text>
          )}
        </ScrollView>
      </StateView>

      {/* Privilege detail (Figma "VIP pages", option A · 2): what it does and which tiers include it. */}
      <Sheet visible={about !== null} onClose={() => setAbout(null)} title={about !== null ? PRIVILEGES[about].title : undefined}>
        {about !== null && (
          <View style={{ gap: 14 }}>
            <LinearGradient colors={tier.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={PRIVILEGES[about].icon} size={28} color="#fff" />
            </LinearGradient>
            <Text>{PRIVILEGES[about].about}</Text>
            <Text variant="caption" muted>Included in</Text>
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              {TIERS.filter((t) => about < t.count).map((t) => (
                <Pressable key={t.key} onPress={() => { setPicked(t.key); setAbout(null); }} accessibilityRole="button" accessibilityLabel={`See ${t.name}`}
                  style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: t.colors[0] }}>
                  <Text variant="caption" color={t.colors[0]} style={{ fontFamily: fonts.bold }}>{t.name}</Text>
                </Pressable>
              ))}
            </Row>
          </View>
        )}
      </Sheet>

      <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
        <Pressable onPress={cta.onPress} disabled={cta.disabled || busy || offline} accessibilityRole="button" accessibilityLabel={cta.label} accessibilityState={{ disabled: cta.disabled || busy }}
          style={{ borderRadius: 28, opacity: cta.disabled ? 0.55 : 1, shadowColor: tier.colors[1], shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
          <LinearGradient colors={tier.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' }}>
            <Text variant="label" color="#fff" style={{ fontSize: 16 }}>{busy ? 'Opening…' : cta.label}</Text>
          </LinearGradient>
        </Pressable>
      </View>
    </View>
  );
}
