import { useAuth } from '@clerk/clerk-expo';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { brand, hasFeature, U } from '@/lib/brand';
import { ContributionsCard } from '@/components/Contributions';
import { FanClubButton } from '@/components/FanClub';
import { LevelBadge, useLevelsOf } from '@/components/LevelBadge';
import { LivePill } from '@/components/LivePill';
import { PressScale } from '@/components/Motion';
import { OfficialBadge, TestBadge } from '@/components/PinnedProfiles';
import { resolveState, StateView } from '@/components/StateView';
import { compactNumber, GlassSheen, IconButton, RoleBadges, Row, Screen, Sheet, Text, TextTabs } from '@/components/ui';
import { VisitorsList } from '@/components/VisitorsList';
import { ProfileMedia } from '@/components/ProfileMedia';
import { Alert } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { rpc } from '@/lib/api';
import { countryName } from '@/lib/country';
import { friendlyError } from '@/lib/errors';
import { useAsync, useOffline } from '@/lib/hooks';
import { hidesLocation } from '@/lib/privacy';
import { useSupabase } from '@/lib/supabase';
import { fonts, useTheme } from '@/lib/theme';
import { displayName, type Profile } from '@/lib/types';
import { shareMessage } from '@/lib/share';

export default function UserProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const supabase = useSupabase();
  const { userId } = useAuth();
  const { c } = useTheme();
  const track = useAnalytics();
  const offline = useOffline();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [tab, setTab] = useState<'profile' | 'videos' | 'replays'>('videos');
  const [photoIndex, setPhotoIndex] = useState(0);
  const [visitorsOpen, setVisitorsOpen] = useState(false);
  const { height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const levels = useLevelsOf(id ? [id] : []);

  const { data, error, loading, reload } = useAsync(async () => {
    const [profile, host, room, followers, follow, followingList, pin, hideLocation, card, official] = await Promise.all([
      supabase.from('profiles').select('id,user_number,verified_at,owner_verified_at,username,display_name,avatar_url,bio,country,signup_country,language,role,status,status_until,deleted_at,active_frame_id,created_at').eq('id', id).maybeSingle(),
      supabase.from('hosts').select('host_code,total_live_seconds').eq('user_id', id).maybeSingle(),
      supabase.from('rooms').select('id,status,title,viewer_count').eq('host_id', id).maybeSingle(),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('followee_id', id),
      supabase.from('follows').select('followee_id').eq('follower_id', userId!).eq('followee_id', id).maybeSingle(),
      supabase.from('follows').select('followee_id', { count: 'exact' }).eq('follower_id', id).limit(1000),
      supabase.from('pinned_profiles').select('user_id').eq('user_id', id).maybeSingle(),
      id === userId ? Promise.resolve(false) : hidesLocation(supabase, id),
      // Beans, diamonds, VIP, visitors and agency name (null until 20261031020000_social_profile.sql is applied).
      supabase.rpc('profile_card', { p_user: id }),
      // Official flag (null until 20261101040000_official_accounts.sql is applied).
      supabase.from('profiles').select('is_official,is_test').eq('id', id).maybeSingle()
        .then((r) => (r.error ? supabase.from('profiles').select('is_official').eq('id', id).maybeSingle() : r)),
    ]);
    if (profile.error) throw profile.error;
    if (!profile.data || (profile.data as { deleted_at?: string | null }).deleted_at) return null; // unknown or removed user
    // Friends = people they follow who follow them back.
    const theirFollowees = (followingList.data ?? []).map((f) => f.followee_id);
    const friends = theirFollowees.length
      ? (await supabase.from('follows').select('*', { count: 'exact', head: true }).eq('followee_id', id).in('follower_id', theirFollowees)).count ?? 0
      : 0;
    return {
      profile: profile.data as Profile, host: host.data, room: room.data, followers: followers.count ?? 0, follows: !!follow.data,
      following: followingList.count ?? 0, friends, pinned: !!pin.data, hideLocation,
      card: (card.error ? null : card.data) as ProfileCardData | null,
      official: !official.error && !!(official.data as { is_official?: boolean } | null)?.is_official,
      test: !official.error && !!(official.data as { is_test?: boolean } | null)?.is_test,
    };
  }, [id, userId], `user:${id}`);

  const isMe = id === userId;
  // Counts one visit per viewer per day (never your own).
  useEffect(() => {
    // Supabase calls only run once awaited or .then()'d: without it no visit was ever saved.
    if (id && !isMe) void supabase.rpc('record_profile_view', { p_user: id }).then(() => {}, () => {});
  }, [id, isMe, supabase]);
  const isFollowing = following ?? data?.follows ?? false;

  const shareProfile = () => {
    if (!data) return;
    void shareMessage(`${displayName(data.profile)} on ${brand.name} — ID ${data.profile.user_number}: ${brand.app.scheme}://user/${id}`);
    track('profile_shared', { user_id: id! });
  };

  const [followBusy, setFollowBusy] = useState(false);
  const toggleFollow = async () => {
    if (followBusy) return;
    setFollowBusy(true);
    const next = !isFollowing;
    setFollowing(next);
    const { error } = next
      ? await supabase.from('follows').insert({ followee_id: id })
      : await supabase.from('follows').delete().eq('follower_id', userId!).eq('followee_id', id);
    if (error) setFollowing(!next);
    else track('follow_toggled', { user_id: id, following: next });
    setFollowBusy(false);
  };

  const moreActions = () =>
    Alert.alert(displayName(data?.profile), undefined, [
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          // block_user also removes follows both ways, so neither of you sees the other's lives in Following.
          try {
            await rpc(supabase, 'block_user', { p_user: id });
            setFollowing(false);
            reload();
            Alert.alert('Blocked', 'You no longer follow each other, and they can no longer message you.');
          } catch (e) {
            Alert.alert('Could not block', friendlyError(e));
          }
        },
      },
      {
        text: 'Report',
        onPress: async () => {
          try {
            await rpc(supabase, 'report_content', { p_target_type: 'user', p_target_id: id, p_reason: 'Reported from profile' });
            track('report_submitted', { target_type: 'user' });
            Alert.alert('Thanks', 'Our moderators will review this account.');
          } catch (e) {
            Alert.alert('Report failed', friendlyError(e));
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const tabs = [
    ...(hasFeature('videos') ? [{ id: 'videos' as const, label: 'Videos' }, { id: 'replays' as const, label: 'Lives' }] : []),
    { id: 'profile' as const, label: 'About' },
  ];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;

  return (
    <Screen edges={[]}>
      {/* No system header: glass buttons float over the cover photo (Figma: App glass kit → Public profile). */}
      <Stack.Screen options={{ headerShown: false }} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d === null, empty: { title: "This account doesn't exist", body: "It may have been deleted." } })}>
        {data && (
          <ScrollView contentContainerStyle={{ paddingBottom: isMe ? 40 : insets.bottom + 110 }}>
            {/* Social profile design B (13 Nov): the photo fills the top, name and badges over it,
                a stats card under it, then the bio. */}
            {(() => {
              const pics = data.profile.avatar_url ? [data.profile.avatar_url] : [];
              const shown = pics[Math.min(photoIndex, pics.length - 1)] ?? null;
              const live = data.room?.status === 'live';
              const heroH = Math.min(Math.round(screenH * 0.52), 460) + insets.top;
              const lv = levels.get(id!);
              const joined = data.profile.created_at ? new Date(data.profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : null;
              // Followers · Following · Beans · Diamonds (owner, 21 Nov 2026: the four numbers back on the profile).
              const stats = [
                // Moves with the Follow button at once, before the refetch.
                { label: 'Followers', value: data.followers + (isFollowing === data.follows ? 0 : isFollowing ? 1 : -1) },
                { label: 'Following', value: data.following },
                { label: U.Earn, value: Number(data.card?.beans ?? 0) },
                { label: U.Spend, value: Number(data.card?.diamonds_sent ?? 0) },
              ];
              return (
                <View>
                  <PressScale scaleTo={0.99} disabled={!live && pics.length < 2}
                    onPress={() => (live ? router.push({ pathname: '/live/[roomId]', params: { roomId: data.room!.id } }) : setPhotoIndex((i) => (i + 1) % pics.length))}
                    accessibilityRole="button" accessibilityLabel={live ? `${displayName(data.profile)} is live, ${data.room!.viewer_count} watching. Watch` : 'Profile photo'}
                    style={{ height: heroH, backgroundColor: c.surfaceRaised, overflow: 'hidden' }}>
                    {shown
                      ? <Image source={shown} contentFit="cover" transition={150} style={StyleSheet.absoluteFill} />
                      : <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary }]}>
                          <Text style={{ fontSize: 120, lineHeight: 140, fontWeight: '800' }} color="rgba(255,255,255,0.35)">{displayName(data.profile).slice(0, 1).toUpperCase()}</Text>
                        </View>}
                    <LinearGradient colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', c.background]} locations={[0, 0.25, 0.55, 1]} style={StyleSheet.absoluteFill} />
                  </PressScale>
                  {/* Name, levels and Visitors sit over the photo but outside its button, so the Visitors tap isn't
                      taken by the photo (owner, 14 Nov: Visitors not working). */}
                  <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: heroH }}>
                    <View pointerEvents="box-none" style={{ position: 'absolute', left: 20, right: 20, bottom: 52, gap: 6 }}>
                      <Row gap={8}>
                        <Text color="#FFFFFF" numberOfLines={1} style={{ flexShrink: 1, fontSize: 30, lineHeight: 36, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 8 }}>{displayName(data.profile)}</Text>
                        {data.test && <TestBadge />}
                        {data.official && <OfficialBadge />}
                      </Row>
                      <Text variant="bodySmall" color="#E2E8F0" selectable style={{ textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 6 }}>
                        ID {data.profile.user_number}{data.profile.username ? ` · @${data.profile.username}` : ''}{data.profile.signup_country && !data.hideLocation ? ` · ${countryName(data.profile.signup_country)}` : ''}{joined ? ` · Joined ${joined}` : ''}
                      </Text>
                      {/* Level badges on the left, Visitors on the right of the same line (owner, 13 Nov). */}
                      <Row gap={6}>
                        <Row gap={6} style={{ flex: 1, flexWrap: 'wrap' }}>
                          {lv && lv.wealth > 0 && <LevelBadge kind="wealth" level={lv.wealth} size="md" />}
                          {lv && lv.host > 0 && data.host && <LevelBadge kind="host" level={lv.host} size="md" />}
                          <RoleBadges profile={data.profile} small checkOwner />
                        </Row>
                        {/* Visitors, design A (13 Nov): a frosted glass pill — eye, number, "Visitors", and an arrow on your own profile. */}
                        {/* Other people's profiles: a flowing LIVE button in the same place while they are live (design A, 14 Nov). */}
                        {!isMe && live && <LivePill viewers={data.room!.viewer_count} onPress={() => router.push({ pathname: '/live/[roomId]', params: { roomId: data.room!.id } })} />}
                        {/* Only you see your Visitors (owner, 14 Nov: nobody sees it on other people's profiles). */}
                        {isMe && data.card && (() => {
                          const pill = (
                            <Row gap={6} style={{ paddingLeft: 10, paddingRight: isMe ? 8 : 12, paddingVertical: 6, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.32)' }}>
                              <GlassSheen radius={999} />
                              <Ionicons name="eye-outline" size={14} color="#FFFFFF" />
                              <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '800', fontSize: 13 }}>{compactNumber(data.card.visitors)}</Text>
                              <Text variant="caption" color="rgba(255,255,255,0.8)" style={{ fontWeight: '500' }}>Visitors</Text>
                              {isMe && <Ionicons name="chevron-forward" size={13} color="#FFFFFF" />}
                            </Row>
                          );
                          // Your own profile opens the list of who visited, right here in a sheet (only you can see it).
                          return isMe
                            ? <Pressable onPress={() => setVisitorsOpen(true)} accessibilityRole="button" accessibilityLabel={`${data.card.visitors} visitors. See who visited`} hitSlop={6}>{pill}</Pressable>
                            : <View accessible accessibilityLabel={`${data.card.visitors} visitors`}>{pill}</View>;
                        })()}
                      </Row>
                    </View>
                  </View>
                  {!live && pics.length > 1 && (
                    <Row gap={5} style={{ position: 'absolute', top: heroH - 40, alignSelf: 'center' }}>
                      {pics.map((u, i) => <View key={u} style={{ width: i === photoIndex ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: i === photoIndex ? c.primary : 'rgba(255,255,255,0.5)' }} />)}
                    </Row>
                  )}

                  <View style={{ paddingHorizontal: 16, gap: 12, marginTop: -30, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
                    <Row gap={0} style={{ paddingVertical: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
                      {stats.map((st, i) => (
                        <View key={st.label} style={{ flex: 1, paddingHorizontal: 8, gap: 2, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: c.border }}>
                          <Text variant="h3" numberOfLines={1} adjustsFontSizeToFit>{compactNumber(st.value)}</Text>
                          <Text variant="caption" muted numberOfLines={1}>{st.label}</Text>
                        </View>
                      ))}
                    </Row>
                    {data.profile.bio && <Text style={{ paddingHorizontal: 4 }}>{data.profile.bio}</Text>}
                    {/* Agency (visitors moved up next to the level badges; Edit profile and Share buttons removed, owner 13 Nov). */}
                    {data.card?.agency && (
                      <Row style={{ paddingHorizontal: 4 }}>
                        <LevelChip label={`${data.card.agency} agency`} colors={c.goldGradient} icon="business" dark />
                      </Row>
                    )}
                  </View>
                </View>
              );
            })()}
          <View style={{ paddingHorizontal: 16, gap: 14, marginTop: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            {/* Fan club first, then Contributions (5 Nov 2026). */}
            {data.host && <FanClubButton hostId={id!} isFollowing={isFollowing} />}
            {data.host && <ContributionsCard hostId={id!} plain />}

            {/* With videos off (brand setting) there is only the About tab (host contributions), so no tab bar. */}
            {tabs.length > 1 && <TextTabs options={tabs} value={activeTab} onChange={setTab} />}
            {activeTab === 'videos' && <ProfileMedia userId={id!} kind="upload" isMe={isMe} />}
            {activeTab === 'replays' && <ProfileMedia userId={id!} kind="live_recording" isMe={isMe} />}
            {activeTab === 'profile' && (
              <View style={{ gap: 12 }}>
                <View style={{ gap: 8 }}>
                  <Text variant="h3">Basic information</Text>
                  <Row gap={8} style={{ flexWrap: 'wrap' }}>
                    {data.profile.signup_country && !data.hideLocation && <InfoChip icon="location-outline" label={countryName(data.profile.signup_country)} />}
                    {data.profile.language && <InfoChip icon="language-outline" label={languageName(data.profile.language)} />}
                    {data.profile.created_at && <InfoChip icon="calendar-outline" label={`Joined ${new Date(data.profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`} />}
                  </Row>
                </View>
              </View>
            )}
          </View>
          </ScrollView>
        )}
      </StateView>
      {/* Your visitors, right on your profile (opened from the Visitors button). */}
      {isMe && (
        <Sheet visible={visitorsOpen} onClose={() => setVisitorsOpen(false)} title="Visitors">
          <View style={{ height: Math.round(screenH * 0.62) }}>
            {visitorsOpen && <VisitorsList compact onOpenPerson={() => setVisitorsOpen(false)} />}
          </View>
        </Sheet>
      )}
      {/* Follow · Chat · Gift (owner's picks P1 without Join, RB5 "Gold & navy metal", G3 gift, 21 Nov 2026): a navy
          Follow pill with a gold rim (polished silver once following), a silver Chat button and a floating 3D present.
          Gift opens their live, so it shows only while they are live. */}
      {data && !isMe && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 12, paddingBottom: insets.bottom + 10, paddingHorizontal: 16, backgroundColor: '#0B1220', borderTopLeftRadius: 22, borderTopRightRadius: 22 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, maxWidth: 608, width: '100%', alignSelf: 'center' }}>
            <PressScale onPress={toggleFollow} accessibilityRole="button" accessibilityLabel={isFollowing ? 'Following. Tap to unfollow' : 'Follow'} scaleTo={0.97}
              style={{ flex: 1, borderRadius: 28, overflow: 'hidden', borderWidth: isFollowing ? 1 : 2, borderColor: isFollowing ? 'rgba(255,255,255,0.8)' : '#E8B54A',
                shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 }}>
              <LinearGradient colors={isFollowing ? ['#F3F4F6', '#9CA3AF', '#E5E7EB'] : ['#1E3A8A', '#0B1E4A', '#1E3A8A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <Ionicons name={isFollowing ? 'checkmark' : 'add'} size={20} color={isFollowing ? '#111827' : '#FDE68A'} />
                <Text color={isFollowing ? '#111827' : '#FDE68A'} style={{ fontFamily: fonts.display, fontSize: 17 }}>{isFollowing ? 'Following' : 'Follow'}</Text>
              </LinearGradient>
            </PressScale>
            <PressScale onPress={() => router.push({ pathname: '/chat/[userId]', params: { userId: id } })} accessibilityRole="button" accessibilityLabel="Chat" scaleTo={0.92} style={{ alignItems: 'center', gap: 4 }}>
              <LinearGradient colors={['#F3F4F6', '#9CA3AF', '#E5E7EB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)' }}>
                <Ionicons name="chatbubble-ellipses" size={23} color="#1F2937" />
              </LinearGradient>
              <Text color="#FDE68A" style={{ fontFamily: fonts.bold, fontSize: 11 }}>Chat</Text>
            </PressScale>
            {data.room?.status === 'live' && (
              <PressScale onPress={() => router.push({ pathname: '/live/[roomId]', params: { roomId: data.room!.id } })} accessibilityRole="button" accessibilityLabel="Send a gift in their live" scaleTo={0.9}
                style={{ alignItems: 'center', gap: 4 }}>
                <View style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ position: 'absolute', bottom: 2, width: 44, height: 10, borderRadius: 5, backgroundColor: 'rgba(245,158,11,0.35)', shadowColor: '#F59E0B', shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }} />
                  <Image source={require('../../../assets/ui/gift-present.png')} style={{ width: 54, height: 54 }} contentFit="contain" accessible={false} />
                </View>
                <Text color="#FBBF24" style={{ fontFamily: fonts.bold, fontSize: 11 }}>Gift</Text>
              </PressScale>
            )}
          </View>
        </View>
      )}
      {/* Floating glass buttons over the backdrop. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        {data && (
          <Row gap={10}>
            <IconButton icon="share-outline" label="Share this profile" onPress={shareProfile} />
            {isMe
              ? <IconButton icon="create-outline" label="Edit profile" onPress={() => router.push('/profile-edit')} />
              : <IconButton icon="ellipsis-horizontal" label="More actions" onPress={moreActions} />}
          </Row>
        )}
      </View>
    </Screen>
  );
}

type ProfileCardData = { fans: number; following: number; friends: number; beans: number; diamonds_sent: number; diamonds_bought: number; visitors: number; is_host: boolean; agency: string | null };

/** Small gradient chip for levels (VIP, Host). */
function LevelChip({ label, colors, icon, dark }: { label: string; colors: readonly [string, string, ...string[]]; icon: 'diamond' | 'business'; dark?: boolean }) {
  const fg = dark ? '#2A1A00' : '#FFFFFF';
  return (
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 }}>
      <Ionicons name={icon} size={12} color={fg} />
      <Text variant="caption" color={fg} style={{ fontWeight: '700' }} numberOfLines={1}>{label}</Text>
    </LinearGradient>
  );
}

/** Glass pill with an icon (Basic information). */
function InfoChip({ icon, label }: { icon: 'location-outline' | 'language-outline' | 'calendar-outline'; label: string }) {
  const { c } = useTheme();
  return (
    <Row gap={8} style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 6, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
      <Ionicons name={icon} size={16} color={c.textMuted} />
      <Text>{label}</Text>
    </Row>
  );
}

const LANGUAGES: Record<string, string> = { en: 'English', ur: 'اردو Urdu', hi: 'Hindi', bn: 'Bangla', ar: 'Arabic', id: 'Indonesian', ms: 'Malay', tr: 'Turkish', ne: 'Nepali', tl: 'Filipino' };
function languageName(code: string) {
  return LANGUAGES[code.slice(0, 2).toLowerCase()] ?? code.toUpperCase();
}
