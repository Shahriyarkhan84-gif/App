import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Children, isValidElement, type ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTabBarSpace } from '@/components/Menus';
import { StateView } from '@/components/StateView';
import { FadeIn, PressScale } from '@/components/Motion';
import { FramedAvatar } from '@/components/FramedAvatar';
import { AgencyOwnerBadge, compactNumber, glassShadow, GlassSheen, HostBadge, IconButton, Row, Screen, SkyBackground, Text, type IconName } from '@/components/ui';
import { hasFeature, U } from '@/lib/brand';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { CONNECTION_TABS, splitConnections } from '@/lib/connections';
import { toVisitorsPage } from '@/lib/visitors';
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
  const { profile, host, isHost, isPlatformAdmin, error, reload } = useProfile();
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
    const [followers, following, card] = await Promise.all([
      supabase.from('follows').select('follower_id').eq('followee_id', profile.id).limit(5000),
      supabase.from('follows').select('followee_id').eq('follower_id', profile.id).limit(5000),
      // Visitors total and today (only the totals are needed here).
      supabase.rpc('my_profile_visitors', { p_limit: 1 }),
    ]);
    if (followers.error) throw followers.error;
    if (following.error) throw following.error;
    const lists = splitConnections((followers.data ?? []).map((r) => r.follower_id as string), (following.data ?? []).map((r) => r.followee_id as string));
    const page = card.error ? null : toVisitorsPage(card.data);
    return { friends: lists.friends.length, followers: lists.followers.length, following: lists.following.length, visitors: page?.total ?? 0, visitorsToday: page?.today ?? 0 };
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

  // Me (Figma "Page options" → Me, Aurora dark): edit and settings up top, a centred glowing photo, then glass menu groups.
  return (
    <SkyBackground>
      {focused && <StatusBar style={appIsDark ? 'light' : 'dark'} />}
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: tabSpace + 16, gap: 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          <Row style={{ justifyContent: 'space-between', paddingTop: 4 }}>
            <IconButton icon="create-outline" label="Edit profile" onPress={() => router.push('/profile-edit')} />
            <IconButton icon="settings-outline" label="Settings" onPress={() => router.push('/settings')} />
          </Row>

          {/* Aurora dark: a centred photo in a cyan-to-violet glowing ring, then the name and ID. */}
          <FadeIn>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <View>
                <Pressable onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })} accessibilityRole="button" accessibilityLabel="View your profile"
                  style={{ borderRadius: 60, shadowColor: d.primary, shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 0 } }}>
                  <LinearGradient colors={d.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 3, borderRadius: 60 }}>
                    <FramedAvatar uri={profile.avatar_url} name={displayName(profile)} size={96} ring={d.background} frameId={profile.active_frame_id} />
                  </LinearGradient>
                </Pressable>
                {/* Frame button on the photo: opens the frames shop to pick or change a frame. */}
                {hasFeature('frames') && (
                  <Pressable onPress={() => router.push('/frames')} accessibilityRole="button" accessibilityLabel="Profile frame" hitSlop={8}
                    style={{ position: 'absolute', right: 0, bottom: 0, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: d.primary, borderWidth: 2, borderColor: d.background }}>
                    <Ionicons name="sparkles" size={14} color={d.primaryText} />
                  </Pressable>
                )}
              </View>
              <Row gap={6} style={{ justifyContent: 'center', maxWidth: '100%' }}>
                <Text variant="h1" color={d.text} numberOfLines={1} style={{ flexShrink: 1 }}>{displayName(profile)}</Text>
                {verified && <HostBadge />}
              </Row>
              <Text variant="bodySmall" color={d.textMuted} selectable accessibilityLabel={`Your ID ${String(profile.user_number).split('').join(' ')}`}>ID {profile.user_number}</Text>
              {(isAgencyOwner || (host && !verified)) && (
                <Row gap={6} style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                  {host && !verified && <Badge label={host.verification_status === 'declined' ? 'Verification declined' : host.verification_status === 'unverified' ? 'Not verified' : 'Verification pending'} />}
                  {isAgencyOwner && <AgencyOwnerBadge small />}
                </Row>
              )}
              <Row gap={0} style={{ alignSelf: 'stretch', marginTop: 8 }}>
                {[
                  ...CONNECTION_TABS.map((tb) => ({ key: tb.id, label: tb.label, open: () => router.push({ pathname: '/connections', params: { tab: tb.id } }) })),
                  { key: 'visitors' as const, label: 'Visitors', open: () => router.push('/visitors') },
                ].map((st, i) => (
                  <Pressable key={st.key} onPress={st.open} accessibilityRole="button"
                    accessibilityLabel={`${social.data ? social.data[st.key] : ''} ${st.label}${st.key === 'visitors' && social.data?.visitorsToday ? `, ${social.data.visitorsToday} today` : ''}`}
                    style={st.key === 'visitors'
                      // Figma "Visitors · button + page": the Visitors button is the highlighted teal one.
                      ? { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 6, borderRadius: 16, borderWidth: 1.5, borderColor: d.primary, backgroundColor: d.glassFill }
                      : { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 6, borderLeftWidth: i && i < 3 ? 1 : 0, borderLeftColor: d.divider }}>
                    <Text variant="h2" color={d.text}>{social.data ? compactNumber(social.data[st.key]) : '–'}</Text>
                    <Text variant="caption" color={st.key === 'visitors' ? d.primary : d.textMuted} style={st.key === 'visitors' ? { fontWeight: '700' } : undefined}>{st.label}</Text>
                    {st.key === 'visitors' && !!social.data?.visitorsToday && (
                      <View style={{ position: 'absolute', top: -7, right: -4, minWidth: 24, paddingHorizontal: 5, height: 18, borderRadius: 9, backgroundColor: '#F43F5E', alignItems: 'center', justifyContent: 'center' }}>
                        <Text color="#fff" style={{ fontSize: 10, fontWeight: '800' }}>+{social.data.visitorsToday}</Text>
                      </View>
                    )}
                  </Pressable>
                ))}
              </Row>
            </View>
          </FadeIn>

          {profile.status !== 'active' && (
            <View style={{ padding: 14, borderRadius: 16, borderWidth: 1, borderColor: d.warning, gap: 4, backgroundColor: d.glassFill }}>
              <Text variant="label" color={d.warning}>Account {profile.status}</Text>
              <Text color={d.textMuted}>{profile.status_until ? `Until ${new Date(profile.status_until).toLocaleString()}` : 'Contact support for details.'}</Text>
            </View>
          )}

          <FadeIn delay={60}>
            <Group>
              {isHost
                ? <MenuRow icon="trending-up-outline" label="Creator Center" onPress={() => router.push('/host/dashboard')} />
                : <MenuRow icon="trending-up-outline" label="Creator Center" detail="Become a host" onPress={() => router.push('/hosting')} />}
              {isHost && !verified && <MenuRow icon="shield-checkmark-outline" label={t('menu.hostingVerification')} onPress={() => router.push('/hosting')} />}
              {hasFeature('events') && <MenuRow icon="megaphone-outline" label="Event Center" onPress={() => router.push('/events')} />}
            </Group>
          </FadeIn>

          <FadeIn delay={110}>
            <Group>
              <MenuRow icon="wallet-outline" label="Wallet" detail={stats.data ? `${compactNumber(stats.data.coins)} ${U.spend}` : undefined} onPress={() => router.push('/wallet')} />
              {(host || stats.data?.hasEarnings) && <MenuRow icon="cash-outline" label="Earnings" detail={stats.data ? `${compactNumber(stats.data.earnings)} ${U.earn}` : undefined} onPress={() => router.push('/earnings')} />}
              {stats.data?.resellerStock != null && <MenuRow icon="storefront-outline" label="Reseller center" detail={`${compactNumber(stats.data.resellerStock)} in stock`} onPress={() => (portalsInApp ? router.push('/reseller-center') : void openPortal('reseller'))} />}
              {hasFeature('frames') && <MenuRow icon="briefcase-outline" label={t('menu.itemBag')} onPress={() => router.push('/item-bag')} />}
              {hasFeature('videos') && <MenuRow icon="create-outline" label="Post" detail="Share a video" onPress={() => router.push('/videos/upload')} />}
            </Group>
          </FadeIn>

          <FadeIn delay={160}>
            <Group>
              <MenuRow icon="star-outline" label="SVIP membership" onPress={() => router.push('/svip')} />
              <MenuRow icon="diamond-outline" label={t('menu.svip')} onPress={() => router.push('/vip')} />
              <MenuRow icon="checkbox-outline" label={t('menu.tasks')} onPress={() => router.push('/tasks')} />
              <MenuRow icon="heart-outline" label="Fans group" onPress={() => router.push('/fans')} />
              {hasFeature('rankings') && <MenuRow icon="podium-outline" label={t('menu.rankings')} onPress={() => router.push('/rankings')} />}
              {hasFeature('videos') && <MenuRow icon="play-circle-outline" label={t('menu.videos')} onPress={() => router.push('/videos')} />}
            </Group>
          </FadeIn>

          <FadeIn delay={210}>
            <Group>
              <MenuRow icon="help-buoy-outline" label={t('menu.support')} onPress={() => router.push('/support')} />
              {/* Only when a feedback board is configured; otherwise the row would just show a setup message. */}
              {!!env.productBridgeUrl && <MenuRow icon="chatbubble-ellipses-outline" label={t('menu.feedback')} onPress={openFeedback} />}
              {isAgencyStaff && hasFeature('agencies') && <MenuRow icon="business-outline" label={t('menu.agency')} onPress={() => (portalsInApp ? router.push('/agency') : void openPortal('agency'))} />}
              {!isAgencyStaff && hasFeature('agencies') && <MenuRow icon="business-outline" label="Agency" onPress={() => router.push('/agency-hub')} />}
              {isPlatformAdmin && <MenuRow icon="analytics-outline" label={t('menu.admin')} onPress={() => (portalsInApp ? router.push('/admin') : void openPortal('admin'))} />}
            </Group>
          </FadeIn>
        </ScrollView>
      </SafeAreaView>
    </SkyBackground>
  );
}

/** A frosted glass group of menu rows; dividers between rows, none after the last. */
function Group({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ borderRadius: 22, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, ...glassShadow }}>
      <GlassSheen radius={22} />
      {rows.map((r, i) => (
        <View key={i}>
          {r}
          {i < rows.length - 1 && <View style={{ height: 1, marginLeft: 64, backgroundColor: c.divider }} />}
        </View>
      ))}
    </View>
  );
}

/** Menu row (kit "List row"): tinted icon tile, label, optional detail, chevron. */
function MenuRow({ icon, label, detail, onPress }: { icon: IconName; label: string; detail?: string; onPress: () => void }) {
  const { c: d } = useTheme();
  return (
    <PressScale onPress={onPress} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={detail ? `${label}, ${detail}` : label}>
      <Row gap={14} style={{ paddingHorizontal: 14, minHeight: 56 }}>
        <LinearGradient colors={[d.violetSurface, d.violetBorder]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={19} color={d.primary} />
        </LinearGradient>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '500' }} color={d.text} numberOfLines={1}>{label}</Text>
        {detail && <Text variant="bodySmall" color={d.textMuted} numberOfLines={1}>{detail}</Text>}
        <Ionicons name="chevron-forward" size={18} color={d.textFaint} />
      </Row>
    </PressScale>
  );
}

function Badge({ label, gold }: { label: string; gold?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: gold ? c.gold : c.surfaceRaised }}>
      <Text variant="caption" color={gold ? c.onGold : c.textMuted} style={{ fontSize: 11, fontWeight: gold ? '700' : '500' }}>{label}</Text>
    </View>
  );
}
