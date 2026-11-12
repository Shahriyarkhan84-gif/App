import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Children, isValidElement, type ReactNode } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTabBarSpace } from '@/components/Menus';
import { StateView } from '@/components/StateView';
import { FadeIn, PressScale } from '@/components/Motion';
import { FramedAvatar } from '@/components/FramedAvatar';
import { AgencyOwnerBadge, compactNumber, HostBadge, Row, Screen, SkyBackground, Text, type IconName } from '@/components/ui';
import { hasFeature, U } from '@/lib/brand';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { CONNECTION_TABS, splitConnections } from '@/lib/connections';
import { env } from '@/lib/env';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { openPortal, portalsInApp } from '@/lib/portals';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { appIsDark, useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';

export default function ProfileScreen() {
  const tabSpace = useTabBarSpace();
  const supabase = useSupabase();
  const { t } = useI18n();
  const track = useAnalytics();
  const { profile, host, isHost, error, reload } = useProfile();
  const offline = useOffline();
  const focused = useIsFocused();
  const { c: d } = useTheme();

  // Balances shown beside Wallet and Earnings.
  const stats = useFocusedAsync(async () => {
    if (!profile) return null;
    const [wallet, earnings, reseller] = await Promise.all([
      supabase.from('wallets').select('coin_balance').eq('user_id', profile.id).maybeSingle(),
      // Hosts, agency owners and the owner (commission beans) all have an Earnings row.
      supabase.from('creator_earnings').select('balance').eq('host_id', profile.id).maybeSingle(),
      // Official resellers get a Reseller center row; anyone else gets null (ignored if it fails).
      supabase.rpc('my_reseller_stock'),
    ]);
    for (const r of [wallet, earnings]) if (r.error) throw r.error;
    return {
      coins: wallet.data?.coin_balance ?? 0,
      earnings: (earnings.data as { balance: number } | null)?.balance ?? 0,
      hasEarnings: !!earnings.data,
      resellerStock: reseller.error || !reseller.data ? null : Number((reseller.data as { stock: number }).stock),
    };
  }, [profile?.id, !!host], profile ? `me:${profile.id}` : undefined);
  useRealtime('wallets', profile ? `user_id=eq.${profile.id}` : undefined, () => stats.reload(), !!profile);

  // Friends · Followers · Following under the name (each opens its list).
  const social = useFocusedAsync(async () => {
    if (!profile) return null;
    const [followers, following] = await Promise.all([
      supabase.from('follows').select('follower_id').eq('followee_id', profile.id).limit(5000),
      supabase.from('follows').select('followee_id').eq('follower_id', profile.id).limit(5000),
    ]);
    if (followers.error) throw followers.error;
    if (following.error) throw following.error;
    const lists = splitConnections((followers.data ?? []).map((r) => r.follower_id as string), (following.data ?? []).map((r) => r.followee_id as string));
    return { friends: lists.friends.length, followers: lists.followers.length, following: lists.following.length };
  }, [profile?.id], profile ? `me-social:${profile.id}` : undefined);

  const openFeedback = async () => {
    if (!env.productBridgeUrl) return Alert.alert('Feedback', 'Set EXPO_PUBLIC_PRODUCTBRIDGE_URL to your ProductBridge board.');
    track('feedback_opened', {});
    await WebBrowser.openBrowserAsync(env.productBridgeUrl);
  };

  if (!profile) return <Screen><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;

  const verified = host?.verification_status === 'approved';
  const isAgencyOwner = profile?.role === 'AGENCY_ADMIN';
  const isAgencyStaff = isAgencyOwner || profile?.role === 'AGENCY_MEMBER';

  return (
    <SkyBackground>
      {focused && <StatusBar style={appIsDark ? 'light' : 'dark'} />}
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: tabSpace + 16, gap: 12, paddingTop: 12, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          {/* Me (Figma "Me page remake", picked B · Profile card + sections, 12 Nov): a profile card, then titled boxes. */}
          <FadeIn style={{ padding: 14, gap: 14, borderRadius: 8, backgroundColor: d.surface, borderWidth: 1, borderColor: d.border }}>
            <Row gap={12}>
              <View>
                <Pressable onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })} accessibilityRole="button" accessibilityLabel="View your profile">
                  <FramedAvatar uri={profile.avatar_url} name={displayName(profile)} size={64} ring={d.surface} frameId={profile.active_frame_id} />
                </Pressable>
                {hasFeature('frames') && (
                  <Pressable onPress={() => router.push('/frames')} accessibilityRole="button" accessibilityLabel="Profile frame" hitSlop={8}
                    style={{ position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: d.primary, borderWidth: 2, borderColor: d.surface }}>
                    <Ionicons name="sparkles" size={11} color={d.primaryText} />
                  </Pressable>
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Row gap={6}>
                  <Text variant="h3" color={d.text} numberOfLines={1} style={{ flexShrink: 1 }}>{displayName(profile)}</Text>
                  {verified && <HostBadge />}
                  {isAgencyOwner && <AgencyOwnerBadge small />}
                </Row>
                <Text variant="caption" color={d.textMuted} selectable accessibilityLabel={`Your ID ${String(profile.user_number).split('').join(' ')}`}>ID {profile.user_number}</Text>
              </View>
              <Pressable onPress={() => router.push('/profile-edit')} accessibilityRole="button" accessibilityLabel="Edit profile" hitSlop={10}>
                <Text color={d.primary} style={{ fontWeight: '700' }}>Edit</Text>
              </Pressable>
            </Row>
            <Row gap={0}>
              {CONNECTION_TABS.map((tb) => (
                <Pressable key={tb.id} onPress={() => router.push({ pathname: '/connections', params: { tab: tb.id } })} accessibilityRole="button"
                  accessibilityLabel={`${social.data ? social.data[tb.id] : ''} ${tb.label}`} style={{ flex: 1, alignItems: 'center', gap: 1 }}>
                  <Text color={d.text} style={{ fontWeight: '700', fontSize: 16 }}>{social.data ? compactNumber(social.data[tb.id]) : '–'}</Text>
                  <Text variant="caption" color={d.textMuted}>{tb.label}</Text>
                </Pressable>
              ))}
            </Row>
          </FadeIn>

          {profile.status !== 'active' && (
            <View style={{ padding: 14, borderRadius: 8, borderWidth: 1, borderColor: d.warning, gap: 4, backgroundColor: d.glassFill }}>
              <Text variant="label" color={d.warning}>Account {profile.status}</Text>
              <Text color={d.textMuted}>{profile.status_until ? `Until ${new Date(profile.status_until).toLocaleString()}` : 'Contact support for details.'}</Text>
            </View>
          )}

          <FadeIn delay={60}>
            <Group title="Hosting">
              {/* Verification first, then Creator Center (owner, 7 Nov): until approved, Creator Center opens the verification steps. */}
              {isHost && verified
                ? <MenuRow icon="trending-up-outline" label="Creator Center" onPress={() => router.push('/host/dashboard')} />
                : <MenuRow icon="trending-up-outline" label="Creator Center" detail={host ? 'Verify first' : 'Become a host'} onPress={() => router.push('/hosting')} />}
              {isAgencyStaff && hasFeature('agencies') && <MenuRow icon="business-outline" label={t('menu.agency')} onPress={() => (portalsInApp ? router.push('/agency') : void openPortal('agency'))} />}
              {!isAgencyStaff && hasFeature('agencies') && <MenuRow icon="business-outline" label="Agency" onPress={() => router.push('/agency-hub')} />}
              {hasFeature('events') && <MenuRow icon="megaphone-outline" label="Event Center" onPress={() => router.push('/events')} />}
            </Group>
          </FadeIn>

          <FadeIn delay={110}>
            <Group title="Money">
              <MenuRow icon="wallet-outline" label="Wallet" detail={stats.data ? `${compactNumber(stats.data.coins)} ${U.spend}` : undefined} onPress={() => router.push('/wallet')} />
              {(host || stats.data?.hasEarnings) && <MenuRow icon="cash-outline" label="Earnings" detail={stats.data ? `${compactNumber(stats.data.earnings)} ${U.earn}` : undefined} onPress={() => router.push('/earnings')} />}
              {stats.data?.resellerStock != null && <MenuRow icon="storefront-outline" label="Reseller center" detail={`${compactNumber(stats.data.resellerStock)} in stock`} onPress={() => (portalsInApp ? router.push('/reseller-center') : void openPortal('reseller'))} />}
              <MenuRow icon="diamond-outline" label={t('menu.svip')} onPress={() => router.push('/svip')} />
            </Group>
          </FadeIn>

          <FadeIn delay={160}>
            <Group title="More">
              <MenuRow icon="checkbox-outline" label={t('menu.tasks')} onPress={() => router.push('/tasks')} />
              <MenuRow icon="heart-outline" label="Fans group" onPress={() => router.push('/fans')} />
              {hasFeature('frames') && <MenuRow icon="briefcase-outline" label={t('menu.itemBag')} onPress={() => router.push('/item-bag')} />}
              {hasFeature('rankings') && <MenuRow icon="podium-outline" label={t('menu.rankings')} onPress={() => router.push('/rankings')} />}
              {hasFeature('videos') && <MenuRow icon="play-circle-outline" label={t('menu.videos')} onPress={() => router.push('/videos')} />}
              {hasFeature('videos') && <MenuRow icon="create-outline" label="Post" detail="Share a video" onPress={() => router.push('/videos/upload')} />}
            </Group>
          </FadeIn>

          <FadeIn delay={210}>
            <Group title="Help">
              <MenuRow icon="help-buoy-outline" label={t('menu.support')} onPress={() => router.push('/support')} />
              {/* Only when a feedback board is configured; otherwise the row would just show a setup message. */}
              {!!env.productBridgeUrl && <MenuRow icon="chatbubble-ellipses-outline" label={t('menu.feedback')} onPress={openFeedback} />}
              {/* "Owner command center" row hidden (owner, 8 Nov); the console stays at admin.zynalive.com and /admin. */}
              <MenuRow icon="settings-outline" label="Settings" onPress={() => router.push('/settings')} />
            </Group>
          </FadeIn>
        </ScrollView>
      </SafeAreaView>
    </SkyBackground>
  );
}

/** A titled box of Me rows (Me remake B): small caps title, then a card with a line between rows. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const { c } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (rows.length === 0) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text variant="caption" color={c.textFaint} accessibilityRole="header" style={{ fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', fontSize: 11 }}>{title}</Text>
      <View style={{ borderRadius: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
        {rows.map((r, i) => (
          <View key={i} style={{ borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderBottomColor: c.divider }}>{r}</View>
        ))}
      </View>
    </View>
  );
}

/** Menu row: small icon, label, optional value, arrow. */
function MenuRow({ icon, label, detail, onPress }: { icon: IconName; label: string; detail?: string; onPress: () => void }) {
  const { c: d } = useTheme();
  return (
    <PressScale onPress={onPress} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={detail ? `${label}, ${detail}` : label}>
      <Row gap={12} style={{ minHeight: 50, paddingHorizontal: 14 }}>
        <Ionicons name={icon} size={18} color={d.primary} />
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '500' }} color={d.text} numberOfLines={1}>{label}</Text>
        {detail && <Text variant="bodySmall" color={d.textMuted} numberOfLines={1}>{detail}</Text>}
        <Ionicons name="chevron-forward" size={18} color={d.textFaint} />
      </Row>
    </PressScale>
  );
}

