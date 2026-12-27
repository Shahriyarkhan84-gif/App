import { useAuth } from '@clerk/clerk-expo';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { U, units } from '@/lib/brand';
import { useAnalytics } from '@/lib/analytics';
import { idempotencyKey, invokeFn, rpc } from '@/lib/api';
import { errorCode, friendlyError } from '@/lib/errors';
import { useGiftAnimations } from '@/lib/giftAnimations';
import { useAsync, useRealtime } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { liveColors, useTheme } from '@/lib/theme';
import type { GiftItem } from '@/lib/types';

import { GiftIcon } from './GiftIcon';
import { FadeIn, Pop, PressScale, SlideIn, stagger } from './Motion';
import { Avatar, Coin, GlassBlur, Row, Text } from './ui';

// Option F "Floating glass" (owner, 20 Nov 2026; Figma "Gift panel — glass options"): no solid panel; the
// recipient, the gifts card and the send bar are separate dark glass cards over the live video. Android has
// no backdrop blur, so its glass is a little more opaque to keep text readable.
const ACCENT = '#FF8FA8';
const GLASS = {
  backgroundColor: Platform.OS === 'android' ? 'rgba(11,18,32,0.72)' : 'rgba(11,18,32,0.45)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.2)',
} as const;

// Panel tabs (owner, 20 Nov 2026). Popular = every gift, Recent = what you sent lately; the rest list
// gifts whose gift_catalog.section names the tab.
const GIFT_TABS = [
  ['popular', 'Popular'], ['recent', 'Recent'], ['activity', 'Activity'], ['fun', 'Fun'], ['treasure', 'Treasure box'],
  ['family', 'Family gifts'], ['privilege', 'Privilege'], ['custom', 'Custom'], ['svip', 'SVIP'],
] as const;
type GiftTab = (typeof GIFT_TABS)[number][0];

// 1, 10, 99, then the pencil for any other number up to 999 (owner, 20 Nov: 188 and 999 replaced by the edit button).
const QUANTITIES = [1, 10, 99];
// The server accepts 1–999 of one gift per send.
const MAX_QUANTITY = 999;
// 50,000 → 50K so the bottom bar keeps room for every quantity.
const compact = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${+(n / 1000).toFixed(1)}K` : n.toLocaleString());

/**
 * Gift panel (owner, 20 Nov 2026: layout of the reference screenshot in the floating-glass style F, with Zynalive's own gift
 * pictures): who receives it, Popular · Recent · Activity · Fun · Treasure box · Family gifts · Privilege · Custom · SVIP tabs, category chips with price sorting, a 4-column
 * grid, and a bottom bar with the balance, quantities 1 · 10 · 99 plus the pencil for any number up to 999, and Send.
 */
export function GiftSheet({ roomId, visible, onClose, host, hostTag = 'Host', pkOpponent }: {
  roomId: string; visible: boolean; onClose: () => void;
  host?: { name: string; avatar?: string | null } | null;
  /** Label under the receiver's name: 'Host', or 'Opponent' when a host gifts the other side of a PK. */
  hostTag?: string;
  /** During a live PK battle: the other host. The viewer can then gift the host, the opponent, or All (both). */
  pkOpponent?: { roomId: string; name: string; avatar?: string | null } | null;
}) {
  const supabase = useSupabase();
  const { userId } = useAuth();
  // Gifts are sent from live video, so the panel is always the dark live look.
  const th = useTheme().c;
  const track = useAnalytics();
  const [tab, setTab] = useState<GiftTab>('popular');
  const [category, setCategory] = useState<string | null>(null);
  const [priceSort, setPriceSort] = useState<0 | 1 | -1>(0);
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [pickedTarget, setTarget] = useState<'host' | 'opponent' | 'all'>('host');
  // Once the battle ends, gifts go to this room's host again.
  const target = pkOpponent ? pickedTarget : 'host';
  const [selected, setSelected] = useState<GiftItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per send intent: a retry after a network error reuses it, so the
  // server charges at most once. A new key is minted after success.
  const [key, setKey] = useState(idempotencyKey);

  const catalog = useAsync(async () => {
    // Server-side cached (60s, Redis) -- every open of this sheet used to hit gift_catalog
    // directly, one of the most frequent reads in the app while a stream is live.
    const { gifts } = await invokeFn<{ gifts: GiftItem[] }>(supabase, 'gift-catalog', {});
    return gifts;
  }, [], 'gift-catalog');
  // Gifts this viewer sent lately, newest first (Recent tab). Loaded only when that tab opens.
  const recent = useAsync(async () => {
    if (tab !== 'recent' || !userId) return [] as number[];
    const { data, error } = await supabase.from('gifts').select('gift_id').eq('sender_id', userId).order('created_at', { ascending: false }).limit(60);
    if (error) throw error;
    return [...new Set((data ?? []).map((g) => g.gift_id as number))];
  }, [tab, userId, visible]);
  const wallet = useAsync(async () => {
    const [{ data, error }, split] = await Promise.all([
      supabase.from('wallets').select('coin_balance,frozen').eq('user_id', userId!).maybeSingle(),
      supabase.from('platform_settings').select('value').eq('key', 'gift_split').maybeSingle(),
    ]);
    // A failed load must not look like an empty wallet.
    if (error) throw error;
    const hostPct = (split.data?.value as { host_pct?: number } | undefined)?.host_pct ?? null;
    return { ...(data ?? { coin_balance: 0, frozen: false }), hostPct };
  }, [userId, visible]);

  // A different gift or quantity is a different send: never reuse the old idempotency key for it.
  // Re-tapping the same choice keeps the key, so a retry after a network error can't charge twice.
  const pick = (g: GiftItem) => {
    if (g.id === selected?.id) return;
    setSelected(g);
    setKey(idempotencyKey());
  };
  const pickTarget = (t: 'host' | 'opponent' | 'all') => {
    if (t === target) return;
    setTarget(t);
    setKey(idempotencyKey());
  };
  const pickQuantity = (q: number) => {
    if (q === quantity) return;
    setQuantity(q);
    setKey(idempotencyKey());
  };
  useRealtime('wallets', `user_id=eq.${userId}`, () => wallet.reload(), visible);
  // An old error (e.g. not enough coins) shouldn't greet the user next time the sheet opens.
  const close = () => {
    setError(null);
    setCustomOpen(false);
    onClose();
  };

  // Who gets it. Without a PK battle it is always this room's host.
  const recipients = !pkOpponent || target === 'host' ? [roomId] : target === 'opponent' ? [pkOpponent.roomId] : [roomId, pkOpponent.roomId];
  const total = (selected?.coin_price ?? 0) * quantity * recipients.length;
  const balance = wallet.data?.coin_balance ?? 0;
  // Until the wallet loads, the balance is unknown: don't claim the user needs more coins.
  const balanceKnown = !!wallet.data;
  const insufficient = balanceKnown && !!selected && total > balance;

  const send = async () => {
    if (!selected) return;
    setSending(true);
    setError(null);
    let delivered = 0;
    try {
      // One send_gift per recipient, each with its own key derived from this send's key: a retry after an
      // error replays the ones that already went through (no second charge) and only tries the rest.
      for (const [i, room] of recipients.entries()) {
        await rpc(supabase, 'send_gift', { p_room_id: room, p_gift_id: selected.id, p_quantity: quantity, p_idempotency_key: recipients.length > 1 ? `${key}:${i}` : key });
        delivered++;
        track('gift_sent', { room_id: room, gift_id: selected.id, coins: selected.coin_price * quantity });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setKey(idempotencyKey());
      wallet.reload();
      onClose();
    } catch (e) {
      // Business errors are final: mint a new key so the next attempt is a new request, unless part of an
      // "All" send already went through; then the same key lets a retry finish it without charging twice.
      if (errorCode(e) !== 'unknown' && delivered === 0) setKey(idempotencyKey());
      setError(delivered > 0 ? `Sent to ${host?.name ?? 'the host'}, but not to ${pkOpponent?.name ?? 'the opponent'}: ${friendlyError(e)}` : friendlyError(e));
      if (delivered > 0) wallet.reload();
    } finally {
      setSending(false);
    }
  };

  const all = catalog.data ?? [];
  const inTab = tab === 'popular' ? all : tab === 'recent' ? (recent.data ?? []).map((id) => all.find((g) => g.id === id)).filter((g): g is GiftItem => !!g) : all.filter((g) => g.section === tab);
  let shown = inTab;
  const categories = [...new Set(inTab.map((g) => g.category).filter((x): x is string => !!x))];
  if (category) shown = shown.filter((g) => g.category === category);
  if (priceSort) shown = [...shown].sort((x, y) => (x.coin_price - y.coin_price) * priceSort);
  const applyCustom = () => {
    const n = Math.min(MAX_QUANTITY, Math.max(1, parseInt(customText, 10) || 1));
    pickQuantity(n);
    setCustomOpen(false);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Close gifts" />
      {/* Recipient pills float over the live video; the gift sheet below is solid (Sunset, Figma B). */}
      <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
        {/* Who gets the gift */}
        {/* Who gets the gift. No card behind this row and no close arrow (owner, 20 Nov): tap above to close.
            During a PK: the host, All (both), or the opponent. */}
        {/* Layout (owner, 20 Nov): host on the left, All in the centre, opponent in the right corner. */}
        <Row style={{ justifyContent: 'space-between', gap: 6 }}>
          <RecipientPill name={host?.name ?? 'Host'} avatar={host?.avatar ?? null} tag={hostTag} on={!pkOpponent || target === 'host'}
            onPress={pkOpponent ? () => pickTarget('host') : undefined} />
          {pkOpponent && (
            <>
              <Pressable onPress={() => pickTarget('all')} accessibilityRole="radio" accessibilityState={{ checked: target === 'all' }} accessibilityLabel="All: both hosts"
                style={{ ...GLASS, overflow: 'hidden', borderWidth: 1.5, borderColor: target === 'all' ? ACCENT : 'rgba(255,255,255,0.2)', borderRadius: 19, height: 38, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' }}>
                <GlassBlur intensity={40} tint="dark" />
                <Text color="#fff" style={{ fontSize: 13, fontWeight: '700' }}>All</Text>
              </Pressable>
              <RecipientPill name={pkOpponent.name} avatar={pkOpponent.avatar ?? null} tag="Opponent" on={target === 'opponent'} onPress={() => pickTarget('opponent')} />
            </>
          )}
        </Row>
      </View>
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: th.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 16, gap: 8, maxHeight: '78%' }}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 4 }}>
          <Text color={th.text} accessibilityRole="header" style={{ fontSize: 18, fontWeight: '800' }}>Send a gift</Text>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close gifts" hitSlop={10}><Ionicons name="close" size={24} color={th.textMuted} /></Pressable>
        </Row>
        <View style={{ flexShrink: 1 }}>
        <Row>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 20, paddingHorizontal: 16 }} style={{ flex: 1 }}>
            {GIFT_TABS.map(([t, label]) => {
              const on = tab === t;
              return (
                <Pressable key={t} onPress={() => { setTab(t); setCategory(null); }} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ alignItems: 'center', gap: 4 }}>
                  <Text color={on ? th.text : th.textMuted} style={{ fontSize: on ? 18 : 16, fontWeight: on ? '800' : '500' }}>{label}</Text>
                  <LinearGradient colors={on ? th.gradient : ['transparent', 'transparent', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: 18, height: 3, borderRadius: 2 }} />
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable onPress={() => { close(); router.push('/item-bag'); }} accessibilityRole="button" accessibilityLabel="Item bag" hitSlop={8} style={{ paddingHorizontal: 14 }}>
            <Ionicons name="file-tray-outline" size={24} color={th.textMuted} />
          </Pressable>
        </Row>

        {/* Categories + price sorting */}
        <Row style={{ paddingTop: 10 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }} style={{ flex: 1 }}>
            {[null, ...categories].map((cat) => {
              const on = category === cat;
              return (
                <Pressable key={cat ?? 'all'} onPress={() => setCategory(cat)} accessibilityRole="button" accessibilityState={{ selected: on }}
                  style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? th.primary : 'transparent', borderWidth: 1, borderColor: on ? 'transparent' : th.border }}>
                  <Text variant="bodySmall" color={on ? th.primaryText : th.textMuted} style={{ fontWeight: on ? '700' : '500' }}>{cat ?? 'All'}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable onPress={() => setPriceSort((p) => (p === 0 ? 1 : p === 1 ? -1 : 0))} accessibilityRole="button"
            accessibilityLabel={priceSort === 1 ? 'Price: low to high' : priceSort === -1 ? 'Price: high to low' : 'Sort by price'}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 12 }}>
            <Text variant="bodySmall" color={priceSort ? th.text : th.textMuted}>Price</Text>
            <Ionicons name={priceSort === 1 ? 'caret-up' : priceSort === -1 ? 'caret-down' : 'swap-vertical'} size={14} color={priceSort ? th.text : th.textMuted} />
          </Pressable>
        </Row>

        {/* Gifts */}
        <ScrollView style={{ flexGrow: 0, minHeight: 240 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, paddingTop: 10, paddingBottom: 8 }}>
          {catalog.loading && !catalog.data ? (
            <View style={{ width: '100%', paddingVertical: 60, alignItems: 'center' }}><ActivityIndicator color={th.primary} /></View>
          ) : catalog.error ? (
            <Pressable onPress={catalog.reload} style={{ width: '100%', paddingVertical: 60, alignItems: 'center' }}>
              <Text color={th.textMuted}>Couldn&apos;t load gifts. Tap to try again.</Text>
            </Pressable>
          ) : shown.length === 0 ? (
            <View style={{ width: '100%', paddingVertical: 60, alignItems: 'center', gap: 8 }}>
              <Ionicons name="gift-outline" size={34} color={th.textMuted} />
              <Text color={th.textMuted}>{tab === 'recent' ? (recent.loading ? 'Loading…' : 'Gifts you send show up here.') : tab === 'popular' ? 'No gifts here yet.' : 'New gifts are coming here soon.'}</Text>
            </View>
          ) : (
            shown.map((g, i) => {
              const on = selected?.id === g.id;
              return (
                <Pop key={g.id} delay={stagger(i, 25)} from={0.7} style={{ width: '25%', padding: 3 }}>
                  <PressScale onPress={() => pick(g)} accessibilityRole="button" accessibilityLabel={`${g.name}, ${units(g.coin_price)}`} accessibilityState={{ selected: on }}
                    style={{ alignItems: 'center', paddingVertical: 8, paddingHorizontal: 2, borderRadius: 16, gap: 3,
                      backgroundColor: on ? th.violetSurface : 'transparent', borderWidth: on ? 1.5 : 1, borderColor: on ? th.primary : th.border }}>
                    <GiftIcon image={g.image} size={62} />
                    <Text variant="caption" color={th.text} numberOfLines={1} style={{ fontSize: 13, fontWeight: '600' }}>{g.name}</Text>
                    <Row gap={3}>
                      <Coin size={12} />
                      <Text variant="caption" color={th.goldText} style={{ fontSize: 13, fontWeight: '700' }}>{g.coin_price.toLocaleString()}</Text>
                    </Row>
                  </PressScale>
                </Pop>
              );
            })
          )}
        </ScrollView>
        </View>

        {/* Messages */}
        {(error || wallet.error || wallet.data?.frozen || insufficient) && (
          <View style={{ marginHorizontal: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: th.violetSurface }}>
            {error ? <Text variant="bodySmall" color={th.danger}>{error}</Text>
              : wallet.error ? <Text variant="bodySmall" color={th.danger}>Couldn&apos;t load your balance. Close and try again.</Text>
              : wallet.data?.frozen ? <Text variant="bodySmall" color={th.warning}>Your {U.spend} are on hold while a payment is reviewed.</Text>
              : <Text variant="bodySmall" color={th.goldText}>You need {(total - balance).toLocaleString()} more {U.spend}. Tap your balance to recharge.</Text>}
          </View>
        )}

        {/* Balance · quantity · Send */}
        <Row gap={8} style={{ paddingBottom: 12, paddingHorizontal: 12 }}>
          <Pressable onPress={() => { close(); router.push('/wallet'); }} accessibilityRole="link" accessibilityLabel={`Balance ${units(balance)}. Recharge`}
            style={{ height: 46, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, borderRadius: 23, overflow: 'hidden', backgroundColor: th.violetSurface }}>
            <Coin size={18} />
            <Text variant="label" color={th.text}>{balanceKnown ? compact(balance) : '…'}</Text>
            <Ionicons name="chevron-forward" size={16} color={th.textMuted} />
          </Pressable>
          <View style={{ flex: 1, height: 46, flexDirection: 'row', alignItems: 'center', borderRadius: 23, paddingLeft: 4, overflow: 'hidden', backgroundColor: th.violetSurface }}>
            {customOpen ? (
              <TextInput value={customText} onChangeText={(t) => setCustomText(t.replace(/[^0-9]/g, '').slice(0, 3))} onSubmitEditing={applyCustom} onBlur={applyCustom}
                keyboardType="number-pad" autoFocus placeholder="1–999" placeholderTextColor={th.textMuted} accessibilityLabel="How many"
                style={{ flex: 1, color: th.text, fontSize: 17, paddingHorizontal: 12 }} />
            ) : (
              // Spread evenly so the bar has no empty gap before Send (owner, 20 Nov: "Adjust bar").
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>
                {(QUANTITIES.includes(quantity) ? QUANTITIES : [quantity, ...QUANTITIES]).map((q) => {
                  const on = quantity === q;
                  return (
                    <Pressable key={q} onPress={() => pickQuantity(q)} accessibilityRole="button" accessibilityLabel={`${q} at a time`} accessibilityState={{ selected: on }}
                      style={{ minWidth: 36, height: 36, borderRadius: 18, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? th.primary : 'transparent' }}>
                      <Text color={on ? th.primaryText : th.text} style={{ fontSize: 15, fontWeight: on ? '800' : '500' }}>{q}</Text>
                    </Pressable>
                  );
                })}
                <Pressable onPress={() => { setCustomText(''); setCustomOpen(true); }} accessibilityRole="button" accessibilityLabel="Type a number" hitSlop={6}
                  style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: th.surface }}>
                  <Ionicons name="pencil" size={17} color={th.text} />
                </Pressable>
              </View>
            )}
            <PressScale onPress={send} disabled={!selected || !balanceKnown || sending || insufficient || !!wallet.data?.frozen} accessibilityRole="button"
              accessibilityLabel={selected ? `Send ${selected.name} ×${quantity}${recipients.length > 1 ? ' to both hosts' : ''}, ${units(total)}` : 'Send'}
              style={{ opacity: !selected || insufficient || wallet.data?.frozen ? 0.5 : 1 }}>
              <LinearGradient colors={th.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                style={{ height: 46, minWidth: 78, paddingHorizontal: 16, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }}>
                {sending ? <ActivityIndicator color="#fff" /> : <Text color="#fff" style={{ fontSize: 17, fontWeight: '800' }}>Send</Text>}
              </LinearGradient>
            </PressScale>
          </View>
        </Row>
        {selected && wallet.data?.hostPct != null && !insufficient && (
          <Text variant="caption" color={th.textMuted} style={{ textAlign: 'center', paddingBottom: 6 }}>
            {selected.name} ×{quantity} · {units(total)} · the host gets {wallet.data.hostPct}%
          </Text>
        )}
      </SafeAreaView>
    </Modal>
  );
}

// Toast lookups shared by every viewer screen: the gift catalogue is loaded once (refreshed after
// 10 minutes) and each sender's name once, so a busy live doesn't cost every viewer two database
// requests per gift.
const TOAST_CATALOG_MS = 10 * 60_000;
let toastCatalog: { at: number; byId: Map<number, { image: string | null; name: string; coin_price: number }> } | null = null;
let toastCatalogLoad: Promise<void> | null = null;
const senderNames = new Map<string, { name: string; avatar: string | null }>();
const MAX_SENDER_NAMES = 500;

// Gifts worth this many diamonds or more (price × quantity) also play the full-screen effect.
export const BIG_GIFT_COINS = 999;
type BigGift = { id: string; sender: string; image: string | null; name: string; count: number };
const bigGiftListeners = new Set<(g: BigGift) => void>();

/** Floating toasts for gifts arriving in a room (realtime). The same gift from the same sender
 * within a few seconds adds up into one combo toast instead of a new one. */
export function GiftToasts({ roomId }: { roomId: string }) {
  const supabase = useSupabase();
  const animations = useGiftAnimations();
  const [toasts, setToasts] = useState<{ id: string; key: string; sender: string; avatar: string | null; image: string | null; gift: string; count: number }[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);
  const giftFor = async (giftId: number) => {
    if (!toastCatalog?.byId.has(giftId) || Date.now() - toastCatalog.at > TOAST_CATALOG_MS) {
      toastCatalogLoad ??= Promise.resolve(supabase.from('gift_catalog').select('id,image,name,coin_price'))
        .then(({ data }) => {
          if (data) toastCatalog = { at: Date.now(), byId: new Map(data.map((g) => [g.id as number, g as { image: string | null; name: string; coin_price: number }])) };
        })
        .catch(() => {})
        .finally(() => {
          toastCatalogLoad = null;
        });
      await toastCatalogLoad;
    }
    return toastCatalog?.byId.get(giftId);
  };
  const senderFor = async (senderId: string) => {
    const known = senderNames.get(senderId);
    if (known) return known;
    const { data } = await supabase.from('profiles').select('display_name,username,avatar_url').eq('id', senderId).maybeSingle();
    const who = { name: data?.display_name ?? data?.username ?? 'Someone', avatar: (data?.avatar_url as string | null | undefined) ?? null };
    if (senderNames.size >= MAX_SENDER_NAMES) senderNames.clear();
    if (data) senderNames.set(senderId, who);
    return who;
  };
  useRealtime('gifts', `room_id=eq.${roomId}`, async (payload) => {
    if (payload.eventType !== 'INSERT') return;
    const g = payload.new as { id: string; sender_id: string; gift_id: number; quantity: number; coins_total?: number };
    const [who, gift] = await Promise.all([senderFor(g.sender_id), giftFor(g.gift_id)]);
    const sender = who.name;
    const key = `${g.sender_id}:${g.gift_id}`;
    const label = gift?.name ?? 'a gift';
    setToasts((all) => {
      const combo = all.find((x) => x.key === key);
      if (combo) return all.map((x) => (x.key === key ? { ...x, id: g.id, count: x.count + g.quantity } : x));
      return [...all.slice(-2), { id: g.id, key, sender, avatar: who.avatar, image: gift?.image ?? null, gift: label, count: g.quantity }];
    });
    const old = timers.current.get(key);
    if (old) clearTimeout(old);
    timers.current.set(key, setTimeout(() => {
      timers.current.delete(key);
      setToasts((t) => t.filter((x) => x.key !== key));
    }, 4000));
    const coins = g.coins_total ?? (gift?.coin_price ?? 0) * g.quantity;
    if (coins >= BIG_GIFT_COINS) bigGiftListeners.forEach((l) => l({ id: g.id, sender, image: gift?.image ?? null, name: gift?.name ?? 'a gift', count: g.quantity }));
  });
  return (
    <View pointerEvents="none" style={{ gap: 8 }}>
      {toasts.map((t) => (
        <FadeIn key={t.key} from={0} style={{ alignSelf: 'flex-start' }}>
        {/* Figma "Chat 3" gift card: sender, gift in a gold circle, big ×count. */}
        <SlideIn style={{ borderRadius: 22, overflow: 'hidden' }}>
          <LinearGradient colors={['#E11D5A', '#E8590C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 6, paddingRight: 14, paddingVertical: 6 }}>
            <Avatar uri={t.avatar} name={t.sender} size={34} />
            <View style={{ maxWidth: 140 }}>
              <Text variant="label" color="#fff" numberOfLines={1} style={{ fontSize: 13 }}>{t.sender}</Text>
              <Text variant="caption" color="#FFE4D6" numberOfLines={1}>sent {t.gift}</Text>
            </View>
            <LinearGradient colors={liveColors.goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }}>
              <GiftIcon image={t.image} size={30} color="#1A1200" animationUrl={t.image ? animations[t.image] : undefined} />
            </LinearGradient>
            <Pop key={t.count} delay={250} from={2}><Text variant="display" color="#FDE68A" style={{ fontSize: 22, lineHeight: 26 }}>×{t.count}</Text></Pop>
          </LinearGradient>
        </SlideIn>
        </FadeIn>
      ))}
    </View>
  );
}

/**
 * Full-screen moment for a big gift (see BIG_GIFT_COINS), fed by the room's <GiftToasts>.
 * Put it last in the screen so it draws over the video; it never takes touches.
 */
export function BigGiftBurst() {
  const animations = useGiftAnimations();
  const [queue, setQueue] = useState<BigGift[]>([]);
  useEffect(() => {
    const add = (g: BigGift) => setQueue((q) => (q.length >= 3 ? q : [...q, g]));
    bigGiftListeners.add(add);
    return () => {
      bigGiftListeners.delete(add);
    };
  }, []);
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 3200);
    return () => clearTimeout(t);
  }, [current]);
  if (!current) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,24,38,0.35)' }}
      accessibilityLiveRegion="polite" accessibilityLabel={`${current.sender} sent ${current.name}`}>
      <Pop key={current.id} from={0.2} style={{ alignItems: 'center', gap: 10 }}>
        <GiftIcon image={current.image} size={180} animationUrl={current.image ? animations[current.image] : undefined} />
        <View style={{ alignItems: 'center', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 22, backgroundColor: 'rgba(6,24,38,0.8)', borderWidth: 1, borderColor: '#FFC24B' }}>
          <Text variant="label" color="#fff">{current.sender}</Text>
          <Text variant="h3" color="#FFC24B">sent {current.name}{current.count > 1 ? ` ×${current.count}` : ''}</Text>
        </View>
      </Pop>
    </View>
  );
}

/** A glass pill for one gift recipient (host or PK opponent); teal outline when chosen. */
function RecipientPill({ name, avatar, tag, on, onPress }: { name: string; avatar: string | null; tag: string; on: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'radio' : undefined} accessibilityState={onPress ? { checked: on } : undefined}
      accessibilityLabel={`${name}, ${tag}`}
      style={{ ...GLASS, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: on ? ACCENT : 'rgba(255,255,255,0.2)', borderRadius: 19, height: 38, padding: 2, paddingRight: 10, gap: 6, flexShrink: 1 }}>
      <GlassBlur intensity={40} tint="dark" />
      <Avatar uri={avatar} name={name} size={30} />
      <View style={{ flexShrink: 1 }}>
        <Text color="#fff" numberOfLines={1} style={{ maxWidth: 100, fontSize: 13, fontWeight: '700', lineHeight: 16 }}>{name}</Text>
        <View style={{ alignSelf: 'flex-start', backgroundColor: on ? 'rgba(255,143,168,0.35)' : 'rgba(255,255,255,0.16)', borderRadius: 5, paddingHorizontal: 5 }}>
          <Text color="#fff" style={{ fontSize: 9, lineHeight: 12, fontWeight: '700' }}>{tag}</Text>
        </View>
      </View>
    </Pressable>
  );
}
