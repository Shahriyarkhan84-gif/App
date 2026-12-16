import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTabBarSpace } from '@/components/Menus';
import { StaffSecurityCard } from '@/components/StaffTwoStepGate';
import { StateView } from '@/components/StateView';
import { FadeIn, PressScale } from '@/components/Motion';
import { useLevelsOf } from '@/components/LevelBadge';
import { FramedAvatar } from '@/components/FramedAvatar';
import { CountryOwnerTag } from '@/components/CountryOwnerTag';
import { AgencyOwnerBadge, compactNumber, Row, Screen, Text, type IconName } from '@/components/ui';
import { hasFeature, U } from '@/lib/brand';
import { useTheme } from '@/lib/theme';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { splitConnections } from '@/lib/connections';
import { env } from '@/lib/env';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { openPortal, portalsInApp } from '@/lib/portals';
import { useProfile } from '@/lib/profile';
import { useAgencyMember } from '@/lib/useAgencyMember';
import { useSupabase } from '@/lib/supabase';

import { displayName } from '@/lib/types';

export default function ProfileScreen() {
  const N = useN();
  const { scheme } = useTheme();
  const tabSpace = useTabBarSpace();
  const supabase = useSupabase();
  const { t } = useI18n();
  const track = useAnalytics();
  const { profile, host, isHost, isPlatformAdmin, error, reload } = useProfile();
  const offline = useOffline();
  const focused = useIsFocused();
  const agencyMember = useAgencyMember();

  // Balances shown beside Wallet and Earnings.
  const stats = useFocusedAsync(async () => {
    if (!profile) return null;
    const [wallet, earnings, reseller, svip, card] = await Promise.all([
      supabase.from('wallets').select('coin_balance').eq('user_id', profile.id).maybeSingle(),
      // Hosts, agency owners and the owner (commission beans) all have an Earnings row.
      supabase.from('creator_earnings').select('balance').eq('host_id', profile.id).maybeSingle(),
      // Official resellers get a Reseller center row; anyone else gets null (ignored if it fails).
      supabase.rpc('my_reseller_stock'),
      // SVIP level and profile visitors for the badges and counts (each ignored if it fails).
      supabase.rpc('my_svip'),
      supabase.rpc('profile_card', { p_user: profile.id }),
    ]);
    for (const r of [wallet, earnings]) if (r.error) throw r.error;
    return {
      coins: wallet.data?.coin_balance ?? 0,
      earnings: (earnings.data as { balance: number } | null)?.balance ?? 0,
      hasEarnings: !!earnings.data,
      resellerStock: reseller.error || !reseller.data ? null : Number((reseller.data as { stock: number }).stock),
      svip: svip.error || !svip.data ? 0 : Number((svip.data as { level?: number }).level ?? 0),
      visitors: card.error || !card.data ? null : Number((card.data as { visitors?: number }).visitors ?? 0),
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


  const levels = useLevelsOf(profile ? [profile.id] : []);

  const openFeedback = async () => {
    if (!env.productBridgeUrl) return Alert.alert('Feedback', 'Set EXPO_PUBLIC_PRODUCTBRIDGE_URL to your ProductBridge board.');
    track('feedback_opened', {});
    await WebBrowser.openBrowserAsync(env.productBridgeUrl);
  };

  if (!profile) return <Screen><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;

  const verified = host?.verification_status === 'approved';
  const isAgencyOwner = profile?.role === 'AGENCY_ADMIN';
  const isAgencyStaff = isAgencyOwner || profile?.role === 'AGENCY_MEMBER' || agencyMember;

  // Me, design B3 · Neon dark (owner's pick, 10 Dec 2026; Canva "Me" options B1–B3, the common
  // live-app layout): photo on the left with name, ID and Lv / SVIP badges; Friends · Following · Fans ·
  // Visitors; Diamonds and Beans cards; an SVIP banner; a 4-column grid of every Me shortcut; then
  // Support and Settings. Always dark, in the neon purple-to-cyan of the logo.
  const openAgency = () => (isAgencyStaff ? (portalsInApp ? router.push('/agency') : void openPortal('agency')) : router.push('/agency-hub'));
  const openProfile = () => router.push({ pathname: '/user/[id]', params: { id: profile.id } });
  const wealth = levels.get(profile.id)?.wealth ?? 0;
  const svip = stats.data?.svip ?? 0;
  const showBeans = !!(host || stats.data?.hasEarnings);
  const tiles: { key: string; icon: IconName; label: string; onPress: () => void }[] = [
    { key: 'level', icon: 'star-outline', label: 'Level', onPress: () => router.push('/level') },
    { key: 'svip', icon: 'diamond-outline', label: t('menu.svip'), onPress: () => router.push('/svip') },
    ...(hasFeature('agencies') ? [{ key: 'agency', icon: 'people-outline' as IconName, label: 'Agency', onPress: openAgency }] : []),
    { key: 'referral', icon: 'person-add-outline', label: 'Referral', onPress: () => router.push('/referral') },
    // Until a host is approved, Creator Center opens the verification steps (owner, 7 Nov).
    { key: 'creator', icon: 'videocam-outline', label: 'Creator Center', onPress: () => router.push(isHost && verified ? '/host/dashboard' : '/hosting') },
    ...(hasFeature('events') ? [{ key: 'events', icon: 'calendar-outline' as IconName, label: 'Event Center', onPress: () => router.push('/events') }] : []),
    ...(hasFeature('frames') ? [{ key: 'bag', icon: 'bag-handle-outline' as IconName, label: t('menu.itemBag'), onPress: () => router.push('/item-bag') }] : []),
    { key: 'tasks', icon: 'checkbox-outline', label: t('menu.tasks'), onPress: () => router.push('/tasks') },
    { key: 'fans', icon: 'heart-outline', label: 'Fans group', onPress: () => router.push('/fans') },
    ...(hasFeature('rankings') ? [{ key: 'rankings', icon: 'podium-outline' as IconName, label: t('menu.rankings'), onPress: () => router.push('/rankings') }] : []),
    ...(hasFeature('videos') ? [
      { key: 'videos', icon: 'play-circle-outline' as IconName, label: t('menu.videos'), onPress: () => router.push('/videos') },
      { key: 'post', icon: 'create-outline' as IconName, label: 'Post', onPress: () => router.push('/videos/upload') },
    ] : []),
    ...(stats.data?.resellerStock != null ? [{ key: 'reseller', icon: 'storefront-outline' as IconName, label: 'Reseller',
      onPress: () => (portalsInApp ? router.push('/reseller-center') : void openPortal('reseller')) }] : []),
  ];
  const counts: { key: string; label: string; value: number | null | undefined; onPress: () => void }[] = [
    { key: 'friends', label: 'Friends', value: social.data?.friends, onPress: () => router.push({ pathname: '/connections', params: { tab: 'friends' } }) },
    { key: 'following', label: 'Following', value: social.data?.following, onPress: () => router.push({ pathname: '/connections', params: { tab: 'following' } }) },
    { key: 'fans', label: 'Fans', value: social.data?.followers, onPress: () => router.push({ pathname: '/connections', params: { tab: 'followers' } }) },
    // Who visited opens on your own profile (only you see it).
    { key: 'visitors', label: 'Visitors', value: stats.data?.visitors, onPress: openProfile },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: N.bg }}>
      {focused && <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />}
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: tabSpace + 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          <Row style={{ justifyContent: 'space-between', paddingTop: 8 }}>
            <Text color={N.text} style={{ fontSize: 26, fontWeight: '800' }} accessibilityRole="header">Me</Text>
            <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings" hitSlop={10}
              style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: N.glass, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="settings-outline" size={22} color={N.text} />
            </Pressable>
          </Row>

          <FadeIn>
            <Pressable onPress={openProfile} accessibilityRole="button" accessibilityLabel={`${displayName(profile)}, ID ${profile.user_number}. View your profile`}>
              <Row gap={14}>
                {/* The photo in a coral-to-orange ring. */}
                <LinearGradient colors={N.c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={{ padding: 3, borderRadius: 52, flexShrink: 0 }}>
                  <View style={{ padding: 3, borderRadius: 49, backgroundColor: N.bg, flexShrink: 0 }}>
                    <FramedAvatar uri={profile.avatar_url} name={displayName(profile)} size={86} frameId={profile.active_frame_id} />
                  </View>
                </LinearGradient>
                <View style={{ flex: 1, gap: 4 }}>
                  <Row gap={6}>
                    <Text color={N.text} numberOfLines={1} style={{ flexShrink: 1, fontSize: 22, fontWeight: '800' }}>{displayName(profile)}</Text>
                    {isAgencyOwner && <CountryOwnerTag userId={profile.id} small fallback={<AgencyOwnerBadge small />} />}
                  </Row>
                  <Text color={N.muted} selectable style={{ fontSize: 13 }}>ID: {profile.user_number}</Text>
                  <Row gap={6} style={{ flexWrap: 'wrap' }}>
                    <Badge icon="star" label={`Lv ${wealth}`} />
                    {svip > 0 && <Badge icon="diamond" label={`SVIP ${svip}`} gold />}
                  </Row>
                </View>
                <Ionicons name="chevron-forward" size={20} color={N.muted} />
              </Row>
            </Pressable>
          </FadeIn>

          <Row gap={0}>
            {counts.map((ct, i) => (
              <Pressable key={ct.key} onPress={ct.onPress} accessibilityRole="button" accessibilityLabel={`${ct.value ?? ''} ${ct.label}`}
                style={{ flex: 1, alignItems: 'center', gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: N.line }}>
                <Text color={N.text} style={{ fontSize: 20, fontWeight: '800' }}>{ct.value == null ? '–' : compactNumber(ct.value)}</Text>
                <Text color={N.muted} style={{ fontSize: 13 }}>{ct.label}</Text>
              </Pressable>
            ))}
          </Row>

          <Row gap={10} style={{ alignItems: 'stretch' }}>
            <WalletCard icon="diamond" label={U.Spend} value={stats.data?.coins} colors={N.c.gradient} onPress={() => router.push('/wallet')} />
            {showBeans && <WalletCard icon="ellipse" label={U.Earn} value={stats.data?.earnings} colors={['#F59E0B', '#EA580C']} onPress={() => router.push('/earnings')} />}
          </Row>

          <PressScale onPress={() => router.push('/svip')} scaleTo={0.98} accessibilityRole="button" accessibilityLabel="SVIP, exclusive frames and badges">
            <LinearGradient colors={[N.c.goldSurface, N.c.violetSurface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 20, borderWidth: 1, borderColor: N.c.goldBorder }}>
              <Ionicons name="diamond" size={20} color={N.gold} />
              <Text color={N.text} style={{ flex: 1, fontWeight: '700' }} numberOfLines={1}>{'SVIP · Exclusive frames & badges'}</Text>
              <Ionicons name="chevron-forward" size={18} color={N.muted} />
            </LinearGradient>
          </PressScale>

          {profile.status !== 'active' && (
            <View style={{ padding: 14, borderRadius: 20, borderWidth: 1, borderColor: N.gold, gap: 4, backgroundColor: N.glass }}>
              <Text variant="label" color={N.gold}>Account {profile.status}</Text>
              <Text color={N.muted}>{profile.status_until ? `Until ${new Date(profile.status_until).toLocaleString()}` : 'Contact support for details.'}</Text>
            </View>
          )}

          {/* Staff (agency, reseller, admin) set up password + two-step here (owner, 20 Nov). */}
          {(isAgencyStaff || stats.data?.resellerStock != null || isPlatformAdmin) && (
            <StaffSecurityCard role={isPlatformAdmin ? 'Admin' : isAgencyStaff ? 'Agency' : 'Reseller'} />
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 8, borderRadius: 24, backgroundColor: N.glass, borderWidth: 1, borderColor: N.line }}>
            {tiles.map((tl) => (
              <PressScale key={tl.key} onPress={tl.onPress} scaleTo={0.94} accessibilityRole="button" accessibilityLabel={tl.label}
                style={{ width: '25%', alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 2 }}>
                <LinearGradient colors={N.c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={tl.icon} size={22} color="#FFFFFF" />
                </LinearGradient>
                <Text color={N.text} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 12, fontWeight: '600' }}>{tl.label}</Text>
              </PressScale>
            ))}
          </View>

          <View style={{ borderRadius: 24, backgroundColor: N.glass, borderWidth: 1, borderColor: N.line, overflow: 'hidden' }}>
            <ListRow icon="headset-outline" label={t('menu.support')} onPress={() => router.push('/support')} />
            {/* Only when a feedback board is configured; otherwise the row would just show a setup message. */}
            {!!env.productBridgeUrl && <ListRow icon="chatbubble-ellipses-outline" label={t('menu.feedback')} onPress={openFeedback} />}
            <ListRow icon="settings-outline" label="Settings" onPress={() => router.push('/settings')} last />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** Me colours from the app look (Sunset, Figma B: cream page, white cards, coral gradient tiles). */
function useN() {
  const { c } = useTheme();
  return { c, bg: c.background, glass: c.surface, line: c.border, text: c.text, muted: c.textMuted, purple: c.primary, violet: c.primary, cyan: c.text, gold: c.goldText };
}

function Badge({ icon, label, gold }: { icon: IconName; label: string; gold?: boolean }) {
  const { c } = useTheme();
  return (
    <LinearGradient colors={gold ? c.goldGradient : c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
      <Ionicons name={icon} size={11} color={gold ? c.onGold : c.primaryText} />
      <Text color={gold ? c.onGold : c.primaryText} style={{ fontSize: 12, fontWeight: '800' }}>{label}</Text>
    </LinearGradient>
  );
}

/** Diamonds or Beans: a gradient card with a soft round icon, the balance and an arrow. */
function WalletCard({ icon, label, value, colors, onPress }: { icon: IconName; label: string; value: number | undefined; colors: readonly [string, string, ...string[]]; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} scaleTo={0.97} accessibilityRole="button" accessibilityLabel={`${label}, ${value ?? ''}`} style={{ flex: 1, borderRadius: 20, overflow: 'hidden' }}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, minHeight: 78 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.25)' }}>
          <Ionicons name={icon} size={20} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text color="#FFFFFF" style={{ fontSize: 13, fontWeight: '600' }}>{label}</Text>
          <Text color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 20, fontWeight: '800' }}>{value == null ? '–' : value.toLocaleString()}</Text>
        </View>
      </LinearGradient>
    </PressScale>
  );
}

function ListRow({ icon, label, onPress, last }: { icon: IconName; label: string; onPress: () => void; last?: boolean }) {
  const N = useN();
  return (
    <PressScale onPress={onPress} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={label}>
      <Row gap={14} style={{ minHeight: 58, paddingHorizontal: 16, borderBottomWidth: last ? 0 : 1, borderBottomColor: N.line }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: N.c.violetSurface }}>
          <Ionicons name={icon} size={20} color={N.violet} />
        </View>
        <Text color={N.text} style={{ flex: 1, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>{label}</Text>
        <Ionicons name="chevron-forward" size={18} color={N.muted} />
      </Row>
    </PressScale>
  );
}
