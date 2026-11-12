import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Children, isValidElement, useState, type ReactNode } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTabBarSpace } from '@/components/Menus';
import { StateView } from '@/components/StateView';
import { FadeIn, PressScale } from '@/components/Motion';
import { FramedAvatar } from '@/components/FramedAvatar';
import { AgencyOwnerBadge, compactNumber, HostBadge, Row, Screen, Sheet, SkyBackground, Text, type IconName } from '@/components/ui';
import { hasFeature, U } from '@/lib/brand';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { CONNECTION_TABS, splitConnections } from '@/lib/connections';
import { levelProgress, type Level, type MyLevels } from '@/lib/levels';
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
  const [levelOpen, setLevelOpen] = useState<'wealth' | 'host' | null>(null);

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
  // Cards (owner, 13 Nov): ID, Wealth level, Host level, VIP. Each level card shows its progress to the next target.
  const lv = levels.data;
  const cards: { key: string; icon: IconName; label: string; value?: string; tint: string; pct?: number; onPress: () => void }[] = [
    { key: 'id', icon: 'finger-print', label: 'ID', value: String(profile.user_number), tint: '#2F7FE4', onPress: () => router.push({ pathname: '/user/[id]', params: { id: profile.id } }) },
    { key: 'wealth', icon: 'diamond', label: 'Wealth', value: lv ? `Lv.${lv.wealth.level}` : undefined, tint: '#06B6D4', pct: lv ? levelProgress(lv.wealth).pct : undefined, onPress: () => setLevelOpen('wealth') },
    { key: 'host', icon: 'mic', label: 'Host', value: lv ? `Lv.${lv.host.level}` : undefined, tint: '#22C55E', pct: lv ? levelProgress(lv.host).pct : undefined, onPress: () => setLevelOpen('host') },
    { key: 'vip', icon: 'star', label: t('menu.svip'), tint: '#F2B33D', onPress: () => router.push('/svip') },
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

          <Row gap={8} style={{ paddingHorizontal: 16, paddingTop: 18 }}>
            {cards.map((cd) => (
              <PressScale key={cd.key} onPress={cd.onPress} scaleTo={0.96} accessibilityRole="button" accessibilityLabel={cd.value ? `${cd.label}, ${cd.value}` : cd.label}
                style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 10, backgroundColor: `${cd.tint}26`, borderWidth: 1, borderColor: `${cd.tint}55` }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: cd.tint }}>
                  <Ionicons name={cd.icon} size={21} color="#FFFFFF" />
                </View>
                <Text color={cd.tint} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 13, fontWeight: '800' }}>{cd.value ?? cd.label}</Text>
                {cd.value && cd.key !== 'vip' && <Text variant="caption" color={d.textMuted} style={{ fontSize: 11 }}>{cd.label}</Text>}
                {cd.pct != null && (
                  <View style={{ alignSelf: 'stretch', marginHorizontal: 8, height: 4, borderRadius: 2, backgroundColor: `${cd.tint}33`, overflow: 'hidden' }}>
                    <View style={{ width: `${Math.round(cd.pct * 100)}%`, height: 4, backgroundColor: cd.tint }} />
                  </View>
                )}
              </PressScale>
            ))}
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
      <Sheet visible={!!levelOpen && !!lv} onClose={() => setLevelOpen(null)} title={levelOpen === 'host' ? 'Host level' : 'Wealth level'}>
        {levelOpen && lv && <LevelDetail kind={levelOpen} level={lv[levelOpen]} />}
      </Sheet>
    </SkyBackground>
  );
}

/** What a level means and how far it is to the next target. */
function LevelDetail({ kind, level }: { kind: 'wealth' | 'host'; level: Level }) {
  const { c } = useTheme();
  const tint = kind === 'host' ? '#22C55E' : '#06B6D4';
  const unit = kind === 'host' ? U.earn : U.spend;
  const { pct, toGo } = levelProgress(level);
  return (
    <View style={{ gap: 12 }}>
      <Row gap={10}>
        <Text style={{ fontSize: 34, fontWeight: '800' }} color={tint}>Lv.{level.level}</Text>
        <Text color={c.textMuted}>of {level.max}</Text>
      </Row>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }} style={{ height: 8, borderRadius: 4, backgroundColor: `${tint}33`, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(pct * 100)}%`, height: 8, backgroundColor: tint }} />
      </View>
      <Text color={c.text}>
        {toGo == null ? 'Top level reached.' : `${toGo.toLocaleString()} more ${unit} to Lv.${level.level + 1} (target ${level.next!.toLocaleString()}).`}
      </Text>
      <Text variant="caption" color={c.textMuted}>
        {kind === 'host'
          ? `Grows with the ${U.earn} you receive from gifts while live. So far: ${level.amount.toLocaleString()}.`
          : `Grows with the ${U.spend} you spend on gifts. So far: ${level.amount.toLocaleString()}.`}
      </Text>
    </View>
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

