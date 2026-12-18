import { useAuth } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Alert, confirmAction } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { enforceInRoom, rpc } from '@/lib/api';
import { hidesLocation } from '@/lib/privacy';
import { countryName } from '@/lib/country';
import { friendlyError } from '@/lib/errors';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { liveColors as c } from '@/lib/theme';

import { LevelBadge, useLevelsOf } from './LevelBadge';
import { compactNumber, GradientBadge, RoleBadges, Row, Text } from './ui';

const CARD = '#0B0E14';
const BLUE = ['#3B8EF0', '#1E5BB8'] as const;

type CardProfile = {
  id: string; user_number: number | null; username: string | null; display_name: string | null; avatar_url: string | null;
  country: string | null; role: string | null; verified_at: string | null; owner_verified_at: string | null; active_frame_id: string | null;
};

/**
 * Mini profile shown when you tap someone in a live room (chat name, host, top gifter), design D ·
 * Photo cover sheet (Figma "Mini profile card — options", picked 19 Nov 2026): their photo fills the top,
 * name, badges, ID and country over it, followers / following / friends, Follow, Message, and for the
 * host or a room admin "Invite" to join the live by voice or video (in place of Profile; tap the photo
 * or name for the full profile). ⋯ opens Mute · Kick (both until the live ends) · Block (until the host
 * unblocks) · Report (viewers see only Report). Every
 * action goes through the same RPCs as the rest of the app, which check permissions on the server.
 */
export function ProfileCard({ userId, roomId, hostId, canModerate, isHost, onClose }: {
  userId: string | null; roomId: string; hostId: string; canModerate: boolean; isHost: boolean; onClose: () => void;
}) {
  const supabase = useSupabase();
  const insets = useSafeAreaInsets();
  const { userId: me } = useAuth();
  const track = useAnalytics();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const levels = useLevelsOf(userId ? [userId] : []);

  const data = useAsync(async () => {
    if (!userId) return null;
    const [p, card, follow, hideLocation] = await Promise.all([
      supabase.from('profiles').select('id,user_number,username,display_name,avatar_url,country,role,verified_at,owner_verified_at,active_frame_id').eq('id', userId).maybeSingle(),
      supabase.rpc('profile_card', { p_user: userId }),
      supabase.from('follows').select('followee_id').eq('follower_id', me!).eq('followee_id', userId).maybeSingle(),
      userId === me ? Promise.resolve(false) : hidesLocation(supabase, userId),
    ]);
    if (p.error) throw p.error;
    const n = (card.data ?? {}) as { fans?: number; following?: number; friends?: number };
    return { profile: p.data as CardProfile | null, followers: n.fans ?? 0, following: n.following ?? 0, friends: n.friends ?? 0, follows: !!follow.data, hideLocation };
  }, [userId, me]);

  const close = () => {
    setFollowing(null);
    setMenu(false);
    onClose();
  };
  const p = data.data?.profile;
  const name = p ? (p.display_name || p.username || 'Someone') : '';
  const isMe = userId === me;
  const isFollowing = following ?? data.data?.follows ?? false;
  // Room tools: never on yourself or the host; the server checks the caller is the host or an admin.
  const showTools = !!userId && canModerate && !isMe && userId !== hostId;
  const lv = userId ? levels.get(userId) : undefined;

  const toggleFollow = async () => {
    if (!userId || busy) return;
    setBusy(true);
    const next = !isFollowing;
    setFollowing(next);
    const { error } = next
      ? await supabase.from('follows').insert({ followee_id: userId })
      : await supabase.from('follows').delete().eq('follower_id', me!).eq('followee_id', userId);
    setBusy(false);
    if (error) {
      setFollowing(!next);
      Alert.alert(next ? "Couldn't follow" : "Couldn't unfollow", friendlyError(error));
    } else track('follow_toggled', { user_id: userId, following: next });
  };

  // Mute and kick last until the live ends; block until the host unblocks (owner, 19 Nov).
  const moderate = async (action: 'mute' | 'kick' | 'block') => {
    if (!userId) return;
    try {
      await rpc(supabase, 'room_moderate', { p_room: roomId, p_target: userId, p_action: action, p_minutes: null });
      void enforceInRoom(supabase, roomId, userId);
      close();
      Alert.alert('Done', `${name} was ${action === 'mute' ? 'muted until the live ends' : action === 'kick' ? 'kicked until the live ends' : 'blocked from your room until you unblock them (Creator Center)'}.`);
    } catch (e) {
      Alert.alert('Action failed', friendlyError(e));
    }
  };
  const report = async () => {
    if (!userId) return;
    try {
      await rpc(supabase, 'report_content', { p_target_type: 'user', p_target_id: userId, p_reason: 'Reported from a live room' });
      track('report_submitted', { target_type: 'user' });
      close();
      Alert.alert('Thanks', 'Our moderators will review this account.');
    } catch (e) {
      Alert.alert('Report failed', friendlyError(e));
    }
  };
  const sendInvite = async (video: boolean) => {
    if (!userId) return;
    try {
      await rpc(supabase, 'invite_to_seat', { p_room: roomId, p_user: userId, p_video: video });
      track('seat_invite_sent', { video });
      close();
      Alert.alert('Invite sent', `${name} can join by ${video ? 'video' : 'voice'} if they say yes. The invite lasts 2 minutes.`);
    } catch (e) {
      Alert.alert("Couldn't invite", friendlyError(e));
    }
  };
  const invite = () => Alert.alert(`Invite ${name}`, 'Ask them to join your live as a guest.', [
    { text: 'Voice call', onPress: () => void sendInvite(false) },
    { text: 'Video call', onPress: () => void sendInvite(true) },
    { text: 'Cancel', style: 'cancel' },
  ]);
  const go = (pathname: '/user/[id]' | '/chat/[userId]') => {
    close();
    if (!userId) return;
    router.push(pathname === '/user/[id]' ? { pathname, params: { id: userId } } : { pathname, params: { userId } });
  };
  // ⋯ menu: room tools for the host / admins, Report for everyone (never on yourself).
  const menuItems: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; sub: string; danger?: boolean; onPress: () => void }[] = [
    ...(showTools ? [
      { icon: 'mic-off' as const, title: 'Mute', sub: "Can't chat until the live ends", onPress: () => void moderate('mute') },
      { icon: 'exit-outline' as const, title: 'Kick', sub: 'Out until the live ends', onPress: () => confirmAction('Kick from the live?', `${name} can't come back until this live ends.`, 'Kick', () => moderate('kick')) },
      { icon: 'ban' as const, title: 'Block', sub: 'Until you unblock them', danger: true, onPress: () => confirmAction('Block from your room?', `${name} can't come back to any of your lives until you unblock them in Creator Center.`, 'Block', () => moderate('block')) },
    ] : []),
    { icon: 'flag' as const, title: 'Report', sub: 'Sent to our moderators', danger: true, onPress: () => confirmAction('Report this account?', 'Our moderators will review it.', 'Report', report) },
  ];
  const location = p ? [p.user_number ? `ID ${p.user_number}` : '', p.country && !data.data?.hideLocation ? countryName(p.country) : '', userId === hostId ? 'Host' : ''].filter(Boolean).join(' · ') : '';

  return (
    <Modal visible={!!userId} transparent animationType="slide" onRequestClose={close}>
      <Pressable onPress={close} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => setMenu(false)} style={{ backgroundColor: CARD, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', paddingBottom: insets.bottom + 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          {data.loading && !p ? (
            <View style={{ paddingVertical: 60, alignItems: 'center' }}><ActivityIndicator color={c.primary} /></View>
          ) : data.error ? (
            <View style={{ paddingVertical: 40, alignItems: 'center', gap: 10 }}>
              <Text color={c.textMuted}>{friendlyError(data.error)}</Text>
              <Pressable onPress={data.reload} accessibilityRole="button"><Text variant="label" color={c.primary}>Try again</Text></Pressable>
            </View>
          ) : !p ? (
            <Text color={c.textMuted} style={{ textAlign: 'center', paddingVertical: 40 }}>This account is no longer available.</Text>
          ) : (
            <View>
              {/* Photo cover: their photo fills the top; tap it for the full profile. */}
              <Pressable onPress={() => go('/user/[id]')} accessibilityRole="button" accessibilityLabel={`Open ${name}'s profile`} style={{ height: 250 }}>
                {p.avatar_url ? (
                  <Image source={{ uri: p.avatar_url }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" transition={150} />
                ) : (
                  <LinearGradient colors={['#4F8FE8', '#1E3A8A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
                    <Text color="rgba(255,255,255,0.55)" style={{ fontSize: 96, lineHeight: 110, fontWeight: '800' }}>{name.slice(0, 1).toUpperCase()}</Text>
                  </LinearGradient>
                )}
                <LinearGradient colors={['rgba(11,14,20,0)', 'rgba(11,14,20,0.7)', CARD]} locations={[0.35, 0.75, 1]} style={{ position: 'absolute', inset: 0 }} />
                <View style={{ position: 'absolute', top: 8, alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.5)' }} />
                <View style={{ position: 'absolute', left: 20, right: 20, bottom: 6, gap: 6 }}>
                  <Row gap={8}>
                    <Text color="#fff" numberOfLines={1} style={{ fontSize: 26, lineHeight: 32, fontWeight: '800', flexShrink: 1 }}>{name}</Text>
                    <RoleBadges profile={p} small checkOwner />
                  </Row>
                  <Row gap={6} style={{ flexWrap: 'wrap' }}>
                    {lv && lv.wealth > 0 && <GradientBadge icon="star" label={`Lv ${lv.wealth}`} />}
                    {lv && lv.host > 0 && <LevelBadge kind="host" level={lv.host} />}
                    {location ? <Text variant="caption" color="rgba(255,255,255,0.75)">{location}</Text> : null}
                  </Row>
                </View>
              </Pressable>
              {!isMe && (
                <Pressable onPress={() => setMenu((m) => !m)} accessibilityRole="button" accessibilityLabel="More" hitSlop={8}
                  style={{ position: 'absolute', top: 14, right: 14, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="ellipsis-horizontal" size={20} color="#fff" />
                </Pressable>
              )}

              <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 12 }}>
                <Row gap={0} style={{ backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 16, paddingVertical: 10 }}>
                  {[[data.data?.followers ?? 0, 'Followers'], [data.data?.following ?? 0, 'Following'], [data.data?.friends ?? 0, 'Friends']].map(([v, l]) => (
                    <View key={l} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                      <Text color="#fff" style={{ fontSize: 17, fontWeight: '800' }}>{compactNumber(v as number)}</Text>
                      <Text variant="caption" color={c.textMuted}>{l}</Text>
                    </View>
                  ))}
                </Row>
                {isMe ? (
                  <WideButton title="View my profile" icon="person" onPress={() => go('/user/[id]')} />
                ) : (
                  <>
                    <Pressable onPress={toggleFollow} disabled={busy} accessibilityRole="button" accessibilityLabel={isFollowing ? 'Following' : 'Follow'} style={{ opacity: busy ? 0.6 : 1 }}>
                      {isFollowing ? (
                        <View style={{ height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}>
                          <Text color="#fff" style={{ fontWeight: '800', fontSize: 15 }}>Following</Text>
                        </View>
                      ) : (
                        <LinearGradient colors={BLUE} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}>
                          <Text color="#fff" style={{ fontWeight: '800', fontSize: 15 }}>+ Follow</Text>
                        </LinearGradient>
                      )}
                    </Pressable>
                    <Row gap={10}>
                      <WideButton title="Message" icon="chatbubble-ellipses" onPress={() => go('/chat/[userId]')} />
                      {showTools ? (
                        <WideButton title="Invite" icon="call" onPress={invite} />
                      ) : (
                        <WideButton title="Profile" icon="person" onPress={() => go('/user/[id]')} />
                      )}
                    </Row>
                  </>
                )}
              </View>

              {menu && (
                <View style={{ position: 'absolute', top: 54, right: 14, width: 250, backgroundColor: '#141A23', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', paddingVertical: 4, boxShadow: '0 10px 30px rgba(0,0,0,0.6)' }}>
                  {menuItems.map((m, i) => (
                    <Pressable key={m.title} onPress={() => { setMenu(false); m.onPress(); }} accessibilityRole="button" accessibilityLabel={m.title}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.08)' }}>
                      <Ionicons name={m.icon} size={18} color={m.danger ? '#FF6B70' : '#fff'} />
                      <View style={{ flex: 1 }}>
                        <Text color={m.danger ? '#FF6B70' : '#fff'} style={{ fontWeight: '800', fontSize: 15 }}>{m.title}</Text>
                        <Text variant="caption" color={c.textMuted}>{m.sub}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function WideButton({ title, icon, onPress }: { title: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={{ flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}>
      <Ionicons name={icon} size={16} color="#fff" />
      <Text color="#fff" style={{ fontWeight: '800', fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}
