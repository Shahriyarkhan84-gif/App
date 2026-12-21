import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, TextInput, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Row, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { inviteLink, parseInviteCode } from '@/lib/referral';
import { shareMessage } from '@/lib/share';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';

type Person = { id: string; display_name: string | null; username: string | null; avatar_url: string | null; joined_at: string; went_live: boolean };
type Referrals = { count: number; people: Person[] };

const GREEN = '#22C55E';

/** Invite friends (owner's pick A, Figma "Referral page · 3 options", 13 Nov). */
export default function ReferralScreen() {
  const { c } = useTheme();
  const supabase = useSupabase();
  const offline = useOffline();
  const track = useAnalytics();
  const { profile } = useProfile();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  // Taken once: the invite-code box shows only in an account's first 7 days.
  const [now] = useState(() => Date.now());
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const r = await supabase.rpc('my_referrals');
    if (r.error) throw r.error;
    return r.data as Referrals;
  }, [supabase], 'my-referrals');

  if (!profile) return null;
  const link = inviteLink(profile.user_number);
  const message = `Join me on Zynalive — live streams, party rooms and friends. ${link}`;
  const newAccount = now - new Date(profile.created_at ?? 0).getTime() < 7 * 24 * 3600 * 1000;

  const copy = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) { await navigator.clipboard.writeText(link); Alert.alert('Copied', 'Your invite link is copied.'); }
      else await shareMessage(link);
      track('referral_copy', {});
    } catch { await shareMessage(link); }
  };
  const whatsapp = async () => {
    track('referral_share', { to: 'whatsapp' });
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
    try { await Linking.openURL(url); } catch { await shareMessage(message); }
  };
  const claim = async () => {
    const n = parseInviteCode(code);
    if (n == null) return Alert.alert('Invite code', 'Type the 8-digit ID of the friend who invited you.');
    setBusy(true);
    try {
      const r = await supabase.rpc('claim_referral', { p_code: n });
      if (r.error) throw r.error;
      Alert.alert('Thanks!', `You joined with ${(r.data as { inviter: string }).inviter}'s invite.`);
      setCode('');
    } catch (e) {
      const m = String((e as Error)?.message ?? '');
      Alert.alert('Invite code', m.includes('own_code') ? "That's your own ID." : m.includes('invalid_code') ? 'No one has that ID.'
        : m.includes('already_referred') ? 'You already joined with an invite.' : m.includes('too_late') ? 'Invite codes only work in your first 7 days.' : friendlyError(e));
    } finally { setBusy(false); }
  };

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
        <View style={{ padding: 20, borderRadius: 14, backgroundColor: c.primary, gap: 8 }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.18)' }}>
            <Ionicons name="gift" size={24} color="#fff" />
          </View>
          <Text color="#fff" style={{ fontSize: 20, fontWeight: '800' }}>Invite friends to Zynalive</Text>
          <Text color="#fff">Share your link. When friends join with it, they show up here.</Text>
        </View>

        <View style={{ padding: 16, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 10 }}>
          <Text variant="caption" color={c.textMuted} style={{ fontWeight: '700' }}>Your invite link</Text>
          <Row style={{ paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: c.background, borderWidth: 1, borderColor: c.border }}>
            <Text numberOfLines={1} selectable style={{ flex: 1 }}>{link.replace(/^https?:\/\//, '')}</Text>
            <Pressable onPress={copy} accessibilityRole="button" hitSlop={8}><Text color={c.primary} style={{ fontWeight: '800' }}>Copy</Text></Pressable>
          </Row>
          <Pressable onPress={whatsapp} accessibilityRole="button" style={{ paddingVertical: 13, borderRadius: 14, alignItems: 'center', backgroundColor: GREEN }}>
            <Text color="#fff" style={{ fontSize: 15, fontWeight: '800' }}>Share to WhatsApp</Text>
          </Pressable>
          <Pressable onPress={() => void shareMessage(message)} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 4 }}>
            <Text color={c.textMuted}>More ways to share</Text>
          </Pressable>
        </View>

        <View style={{ padding: 16, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 8 }}>
          <Text style={{ fontSize: 15, fontWeight: '800' }}>How it works</Text>
          {['Share your link', 'Your friend signs up with it', 'They appear in your list below'].map((s, i) => (
            <Text key={s} color={c.textMuted}>{i + 1}  {s}</Text>
          ))}
        </View>

        {newAccount && (
          <View style={{ padding: 16, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: '800' }}>Did a friend invite you?</Text>
            <Text color={c.textMuted}>Type their ID (first 7 days only).</Text>
            <Row gap={10}>
              <TextInput value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" placeholder="8-digit ID" placeholderTextColor={c.textMuted}
                accessibilityLabel="Friend's ID" style={{ flex: 1, color: c.text, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.background }} />
              <Pressable onPress={claim} disabled={busy} accessibilityRole="button" style={{ paddingHorizontal: 16, justifyContent: 'center', borderRadius: 14, backgroundColor: c.primary, opacity: busy ? 0.6 : 1 }}>
                <Text color="#fff" style={{ fontWeight: '800' }}>Add</Text>
              </Pressable>
            </Row>
          </View>
        )}

        <View style={{ padding: 16, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 12, minHeight: 120 }}>
          <Text style={{ fontSize: 15, fontWeight: '800' }}>Friends who joined{data ? ` (${data.count})` : ''}</Text>
          <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.people.length === 0,
            empty: { title: 'No one yet', body: 'Share your link and friends who sign up with it appear here.' } })}>
            {data?.people.map((p) => (
              <Pressable key={p.id} onPress={() => router.push({ pathname: '/user/[id]', params: { id: p.id } })} accessibilityRole="button">
                <Row gap={10}>
                  <Avatar uri={p.avatar_url} name={displayName(p)} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800' }}>{displayName(p)}</Text>
                    <Text variant="caption" color={c.textMuted}>{p.went_live ? 'Went live' : 'Joined'} · {new Date(p.joined_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</Text>
                  </View>
                </Row>
              </Pressable>
            ))}
          </StateView>
        </View>
      </ScrollView>
    </Screen>
  );
}
