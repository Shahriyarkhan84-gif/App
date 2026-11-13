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
import { LEVEL_TINT, levelProgress, type MyLevels } from '@/lib/levels';
import { LevelBadge } from '@/components/LevelBadge';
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

  // Wealth (diamonds spent on gifts) and host (beans received) levels for the cards.
  const levels = useFocusedAsync(async () => {
    if (!profile) return null;
    const r = await supabase.rpc('my_levels');
    return r.error ? null : (r.data as MyLevels);
  }, [profile?.id], profile ? `me-levels:${profile.id}` : undefined);

  const openFeedback = async () => {
    if (!env.productBridgeUrl) return Alert.alert('Feedback', 'Set EXPO_PUBLIC_PRODUCTBRIDGE_URL to your ProductBridge board.');
    track('feedback_opened', {});
    await WebBrowser.openBrowserAsync(env.productBridgeUrl);
  };

  if (!profile) return <Screen><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;

  const verified = host?.verification_status === 'approved';
  const isAgencyOwner = profile?.role === 'AGENCY_ADMIN';
  const isAgencyStaff = isAgencyOwner || profile?.role === 'AGENCY_MEMBER';

  // Me (owner's reference, 13 Nov): settings and edit at the top right, a big centred photo and name,
  // Friends · Following · Followers, four shortcut cards, then plain rows with round colour icons,
  // groups split by a darker band. Zynalive's own colours and icons; no purple or pink.
  // Level cards (owner, 13 Nov; Figma "Level cards · Me + level pages"): Wealth level and Host level.
  const lv = levels.data;
  const levelCards = [
    { kind: 'wealth' as const, icon: 'diamond' as IconName, label: 'Wealth level', level: lv?.wealth, tint: LEVEL_TINT.wealth, href: { pathname: '/level', params: { tab: 'wealth' } } as const },
    { kind: 'host' as const, icon: 'mic' as IconName, label: 'Host level', level: lv?.host, tint: LEVEL_TINT.host, href: { pathname: '/level', params: { tab: 'host' } } as const },
  ];
  const counts = [CONNECTION_TABS[0], CONNECTION_TABS[2], CONNECTION_TABS[1]];

  return (
    <SkyBackground>
      {focused && <StatusBar style={appIsDark ? 'light' : 'dark'} />}
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: tabSpace + 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          <Row gap={18} style={{ justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 8 }}>
            <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings" hitSlop={10}>
              <Ionicons name="settings-outline" size={26} color={d.text} />
            </Pressable>
            <Pressable onPress={() => router.push('/profile-edit')} accessibilityRole="button" accessibilityLabel="Edit profile" hitSlop={10}>
              <Ionicons name="person-circle-outline" size={28} color={d.text} />
            </Pressable>
          </Row>

          <FadeIn style={{ alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8 }}>
            <View>
              <Pressable onPress={() => router.push({ pathname: '/user/[id]', params: { id: profile.id } })} accessibilityRole="button" accessibilityLabel="View your profile">
                <FramedAvatar uri={profile.avatar_url} name={displayName(profile)} size={104} ring={d.gold} frameId={profile.active_frame_id} />
              </Pressable>
              {hasFeature('frames') && (
                <Pressable onPress={() => router.push('/frames')} accessibilityRole="button" accessibilityLabel="Profile frame" hitSlop={8}
                  style={{ position: 'absolute', right: 0, bottom: 0, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: d.primary, borderWidth: 2, borderColor: d.background }}>
                  <Ionicons name="sparkles" size={13} color={d.primaryText} />
                </Pressable>
              )}
            </View>
            <Row gap={6} style={{ justifyContent: 'center', maxWidth: '100%' }}>
              <Text variant="h2" color={d.text} numberOfLines={1} style={{ flexShrink: 1 }}>{displayName(profile)}</Text>
              {verified && <HostBadge />}
              {isAgencyOwner && <AgencyOwnerBadge small />}
            </Row>
            <Text variant="caption" color={d.textMuted} selectable accessibilityLabel={`Your ID ${String(profile.user_number).split('').join(' ')}`}>ID {profile.user_number}</Text>
          </FadeIn>

          <Row gap={0} style={{ paddingHorizontal: 16, paddingTop: 18 }}>
            {counts.map((tb) => (
              <Pressable key={tb.id} onPress={() => router.push({ pathname: '/connections', params: { tab: tb.id } })} accessibilityRole="button"
                accessibilityLabel={`${social.data ? social.data[tb.id] : ''} ${tb.label}`} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                <Text color={d.text} style={{ fontWeight: '800', fontSize: 22 }}>{social.data ? compactNumber(social.data[tb.id]) : '–'}</Text>
                <Text color={d.textMuted} style={{ fontSize: 14 }}>{tb.label}</Text>
              </Pressable>
            ))}
          </Row>

          {/* Level button (owner, 13 Nov): opens Level with Wealth Level and Host Level as tabs. */}
          <PressScale onPress={() => router.push('/level')} scaleTo={0.98} accessibilityRole="button"
            accessibilityLabel={lv ? `Level: wealth ${lv.wealth.level}, host ${lv.host.level}` : 'Level'}
            style={{ marginHorizontal: 16, marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: d.surface, borderWidth: 1, borderColor: d.border }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2F7FE4' }}>
              <Ionicons name="ribbon" size={18} color="#FFFFFF" />
            </View>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '800' }}>Level</Text>
            {lv && <LevelBadge kind="wealth" level={lv.wealth.level} size="md" />}
            {lv && <LevelBadge kind="host" level={lv.host.level} size="md" />}
            <Ionicons name="chevron-forward" size={18} color={d.textMuted} />
          </PressScale>

          <Row gap={16} style={{ paddingHorizontal: 16, paddingTop: 12, alignItems: 'stretch' }}>
            {levelCards.map((cd) => {
              const prog = cd.level ? levelProgress(cd.level) : null;
              return (
                <PressScale key={cd.kind} onPress={() => router.push(cd.href)} scaleTo={0.97} accessibilityRole="button"
                  accessibilityLabel={cd.level ? `${cd.label}, level ${cd.level.level}` : cd.label}
                  style={{ flex: 1, gap: 8, padding: 14, borderRadius: 12, backgroundColor: `${cd.tint}26`, borderWidth: 1, borderColor: `${cd.tint}66` }}>
                  <Row gap={8}>
                    <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: cd.tint }}>
                      <Ionicons name={cd.icon} size={16} color="#FFFFFF" />
                    </View>
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '800' }}>{cd.label}</Text>
                    <Ionicons name="chevron-forward" size={14} color={d.textMuted} />
                  </Row>
                  <Text color={cd.tint} style={{ fontSize: 26, fontWeight: '800' }}>{cd.level ? `Lv.${cd.level.level}` : 'Lv.–'}</Text>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: `${cd.tint}40`, overflow: 'hidden' }}>
                    <View style={{ width: `${Math.round((prog?.pct ?? 0) * 100)}%`, height: 6, backgroundColor: cd.tint }} />
                  </View>
                  <Text variant="caption" color={d.textMuted} style={{ fontSize: 11 }}>
                    {!cd.level || !prog ? ' ' : prog.toGo == null ? 'Top level' : `${prog.toGo.toLocaleString()} to Lv.${cd.level.level + 1}`}
                  </Text>
                </PressScale>
              );
            })}
          </Row>

          {profile.status !== 'active' && (
            <View style={{ margin: 16, marginBottom: 0, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: d.warning, gap: 4, backgroundColor: d.glassFill }}>
              <Text variant="label" color={d.warning}>Account {profile.status}</Text>
              <Text color={d.textMuted}>{profile.status_until ? `Until ${new Date(profile.status_until).toLocaleString()}` : 'Contact support for details.'}</Text>
            </View>
          )}

          <View style={{ height: 16 }} />
          <Group>
            {/* Verification first, then Creator Center (owner, 7 Nov): until approved, Creator Center opens the verification steps. */}
            {isHost && verified
              ? <MenuRow icon="trending-up" tint="#14B8A6" label="Creator Center" onPress={() => router.push('/host/dashboard')} />
              : <MenuRow icon="trending-up" tint="#14B8A6" label="Creator Center" detail={host ? 'Verify first' : 'Become a host'} onPress={() => router.push('/hosting')} />}
            {hasFeature('agencies') && <MenuRow icon="business" tint="#14B8A6" label={isAgencyStaff ? t('menu.agency') : 'Agency'} onPress={() => (isAgencyStaff ? (portalsInApp ? router.push('/agency') : void openPortal('agency')) : router.push('/agency-hub'))} />}
            {hasFeature('events') && <MenuRow icon="megaphone" tint="#06B6D4" label="Event Center" onPress={() => router.push('/events')} />}
          </Group>

          <Group>
            <MenuRow icon="star" tint="#F2B33D" label={t('menu.svip')} onPress={() => router.push('/svip')} />
            <MenuRow icon="wallet" tint="#2F7FE4" label="Wallet" detail={stats.data ? `${compactNumber(stats.data.coins)} ${U.spend}` : undefined} onPress={() => router.push('/wallet')} />
            {(host || stats.data?.hasEarnings) && <MenuRow icon="cash" tint="#22C55E" label="Earnings" detail={stats.data ? `${compactNumber(stats.data.earnings)} ${U.earn}` : undefined} onPress={() => router.push('/earnings')} />}
            {stats.data?.resellerStock != null && <MenuRow icon="storefront" tint="#0EA5E9" label="Reseller center" detail={`${compactNumber(stats.data.resellerStock)} in stock`} onPress={() => (portalsInApp ? router.push('/reseller-center') : void openPortal('reseller'))} />}
            {hasFeature('frames') && <MenuRow icon="briefcase" tint="#F59E0B" label={t('menu.itemBag')} onPress={() => router.push('/item-bag')} />}
          </Group>

          <Group>
            <MenuRow icon="checkbox" tint="#22C55E" label={t('menu.tasks')} onPress={() => router.push('/tasks')} />
            <MenuRow icon="heart" tint="#EF4444" label="Fans group" onPress={() => router.push('/fans')} />
            {hasFeature('rankings') && <MenuRow icon="podium" tint="#F2B33D" label={t('menu.rankings')} onPress={() => router.push('/rankings')} />}
            {hasFeature('videos') && <MenuRow icon="play-circle" tint="#0EA5E9" label={t('menu.videos')} onPress={() => router.push('/videos')} />}
            {hasFeature('videos') && <MenuRow icon="create" tint="#14B8A6" label="Post" detail="Share a video" onPress={() => router.push('/videos/upload')} />}
          </Group>

          <Group>
            <MenuRow icon="help-buoy" tint="#2F7FE4" label={t('menu.support')} onPress={() => router.push('/support')} />
            {/* Only when a feedback board is configured; otherwise the row would just show a setup message. */}
            {!!env.productBridgeUrl && <MenuRow icon="chatbubble-ellipses" tint="#06B6D4" label={t('menu.feedback')} onPress={openFeedback} />}
            {/* "Owner command center" row hidden (owner, 8 Nov); the console stays at admin.zynalive.com and /admin. */}
          </Group>
        </ScrollView>
      </SafeAreaView>
    </SkyBackground>
  );
}

/** A group of Me rows: no box or lines, a darker band above it separates it from the last group. */
function Group({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (rows.length === 0) return null;
  return (
    <View style={{ borderTopWidth: 10, borderTopColor: c.surface, paddingVertical: 4 }}>
      {rows}
    </View>
  );
}

/** Menu row: round colour icon, label, optional value, arrow. */
function MenuRow({ icon, tint, label, detail, onPress }: { icon: IconName; tint: string; label: string; detail?: string; onPress: () => void }) {
  const { c: d } = useTheme();
  return (
    <PressScale onPress={onPress} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={detail ? `${label}, ${detail}` : label}>
      <Row gap={14} style={{ minHeight: 60, paddingHorizontal: 16 }}>
        <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: tint }}>
          <Ionicons name={icon} size={19} color="#FFFFFF" />
        </View>
        <Text style={{ flex: 1, fontSize: 17, fontWeight: '500' }} color={d.text} numberOfLines={1}>{label}</Text>
        {detail && <Text variant="bodySmall" color={d.textMuted} numberOfLines={1}>{detail}</Text>}
        <Ionicons name="chevron-forward" size={18} color={d.textFaint} />
      </Row>
    </PressScale>
  );
}

