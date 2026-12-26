import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused, useNavigation } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { brand, hasFeature } from '@/lib/brand';
import { useTabBarSpace, useTabBarStyle } from '@/components/Menus';
import { LinearGradient } from 'expo-linear-gradient';

import { HostVerificationCard } from '@/components/HostVerificationCard';
import { FadeIn, Pop } from '@/components/Motion';
import { StateView, type ViewState } from '@/components/StateView';
import { Button, Card, GlassBlur, Row, Screen, Text, type IconName } from '@/components/ui';
import type { PartyLayout } from '@/components/PartySeats';
import { Alert, confirmAction } from '@/lib/alert';
import { useAnalytics } from '@/lib/analytics';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline, useRealtime } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { fonts, liveColors, useTheme } from '@/lib/theme';
import { CATEGORIES, categoryLabel } from '@/lib/types';

type LiveMode = 'live' | 'voice' | 'video';
// Multi-guest and Audio LIVE are party rooms; brands without party rooms only get solo LIVE.
// Go live design B (13 Nov): round mode buttons with a label under each, Live · Audio · Multi.
const LIVE_MODES: { key: LiveMode; label: string; a11y: string; icon: IconName }[] = [
  { key: 'live' as const, label: 'Live', a11y: 'Solo live', icon: 'camera-outline' as const },
  { key: 'voice' as const, label: 'Audio', a11y: 'Audio live', icon: 'mic-outline' as const },
  { key: 'video' as const, label: 'Multi', a11y: 'Multi-guest live', icon: 'people-outline' as const },
].filter((m) => m.key === 'live' || hasFeature('partyRooms'));

/** Round button with a label under it, down the right side of the camera (Flip, Cover, Creator Center).
 * Coral gradient circle (Figma kit, 16 Dec): same look as the room's other round icon buttons. */
function SideTool({ icon, label, gradient, onPress }: { icon: IconName; label: string; gradient: readonly [string, string, ...string[]]; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center', gap: 4 }}>
      <LinearGradient colors={gradient} style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' }}>
        <Ionicons name={icon} size={22} color="#fff" />
      </LinearGradient>
      <Text variant="caption" color="#fff" style={{ fontSize: 11, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 }}>{label}</Text>
    </Pressable>
  );
}

export default function CreateScreen() {
  const tabSpace = useTabBarSpace();
  const tabBarStyle = useTabBarStyle();
  const navigation = useNavigation();
  const supabase = useSupabase();
  const { c } = useTheme();
  const track = useAnalytics();
  const offline = useOffline();
  const { profile, host, isHost, error: profileError, reload: reloadProfile } = useProfile();
  const [camera, requestCamera] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  // Start from the room's last title and category until the host changes them.
  const [titleEdit, setTitle] = useState<string | null>(null);
  const [categoryEdit, setCategory] = useState<(typeof CATEGORIES)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Front or back camera; Flip changes it and the live broadcast uses the same one.
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  // Only hold the camera while this tab is on screen, so the broadcast can take it.
  const focused = useIsFocused();

  const room = useFocusedAsync(async () => {
    if (!profile) return null;
    const [{ data, error }, { data: setting, error: settingError }, { data: modeRow }, { data: layoutRow }] = await Promise.all([
      supabase.from('rooms').select('id,status,title,category,cover_url').eq('host_id', profile.id).maybeSingle(),
      supabase.from('platform_settings').select('value').eq('key', 'host_verification').maybeSingle(),
      supabase.from('rooms').select('mode').eq('host_id', profile.id).maybeSingle(),
      supabase.from('rooms').select('party_layout').eq('host_id', profile.id).maybeSingle(),
    ]);
    // A failed load must not look like "no cover" or "not live".
    if (error) throw error;
    if (settingError) throw settingError;
    const mode = (modeRow?.mode ?? 'live') as 'live' | 'voice' | 'video';
    const partyLayout: PartyLayout = layoutRow?.party_layout === 'round' ? 'round' : 'spotlight';
    const settingValue = setting?.value as { required_to_go_live?: boolean; required_to_become_host?: boolean } | undefined;
    const verificationRequired = settingValue?.required_to_go_live !== false;
    const becomeHostRequired = settingValue?.required_to_become_host !== false;
    return data
      ? { ...data, mode, partyLayout, verificationRequired, becomeHostRequired }
      : { verificationRequired, becomeHostRequired, mode, partyLayout, id: null as string | null, status: null, title: '', cover_url: null as string | null };
  }, [profile?.id, isHost]);

  const title = titleEdit ?? room.data?.title ?? '';
  const savedCategory = (room.data as { category?: string } | null | undefined)?.category;
  const category: (typeof CATEGORIES)[number] = categoryEdit
    ?? ((CATEGORIES as readonly string[]).includes(savedCategory ?? '') ? (savedCategory as (typeof CATEGORIES)[number]) : 'chat');

  // Didit results arrive as a notification; refresh the host's status when one lands.
  useRealtime('notifications', profile ? `user_id=eq.${profile.id}` : undefined, (p) => {
    if ((p.new as { type?: string }).type === 'verification') void reloadProfile();
  }, !!profile);

  const verification = host?.verification_status ?? 'unverified';
  // Wait for the room/settings before deciding, so the verification card doesn't flash.
  // required_to_go_live is off live (grandfathered hosts — and go_live() itself exempts them even
  // if it's switched on — can stream unverified); but becoming a host for the first time (17 Dec
  // 2026) needs an approved application by default (required_to_become_host), independent of that.
  const needsVerification = !!room.data && verification !== 'approved' && !(host?.grandfathered)
    && (host ? room.data.verificationRequired : room.data.becomeHostRequired);

  // Streaming needs a room and Host ID (the user's own ID), created the first time someone adds a cover or goes live.
  const ensureHost = async () => {
    if (isHost) return;
    await rpc(supabase, 'become_host');
    track('became_host', {});
    await reloadProfile();
  };

  const goLive = async () => {
    setBusy(true);
    try {
      await ensureHost();
      const live = await rpc<{ id: string; mode?: string }>(supabase, 'go_live', { p_title: title.trim() || 'Live now', p_category: category });
      track('went_live', { category });
      // Voice/video parties (chosen on the Party tab) open the party room instead of the solo live screen.
      if (live?.mode === 'voice' || live?.mode === 'video') router.push({ pathname: '/party/[roomId]', params: { roomId: live.id } });
      else router.push({ pathname: '/host/live', params: { facing } });
    } catch (e) {
      Alert.alert('Could not go live', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const endLive = async () => {
    setBusy(true);
    try {
      await rpc(supabase, 'end_live');
      room.reload();
    } catch (e) {
      Alert.alert('Could not end the live', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  // LIVE (solo), Multi-guest LIVE (video party) or Audio LIVE (voice party); sticks to the room.
  const changeMode = async (next: LiveMode) => {
    setBusy(true);
    try {
      await ensureHost();
      await rpc(supabase, 'set_room_mode', { p_mode: next });
      room.reload();
    } catch (e) {
      Alert.alert('Could not switch', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  // Voice parties: the host picks the seat layout (Spotlight or Round table) before going live.
  const changeLayout = async (next: PartyLayout) => {
    setBusy(true);
    try {
      await ensureHost();
      await rpc(supabase, 'set_party_layout', { p_layout: next });
      room.reload();
    } catch (e) {
      Alert.alert('Could not change the layout', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  // Covers are required to go live: uploaded to covers/<user id>/ and attached by set_room_cover().
  const pickCover = async () => {
    if (!profile) return;
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [3, 4], quality: 1 });
    if (picked.canceled || !picked.assets[0]) return;
    setUploading(true);
    try {
      await ensureHost();
      const ref = await ImageManipulator.manipulate(picked.assets[0].uri).resize({ width: 900 }).renderAsync();
      const out = await ref.saveAsync({ compress: 0.8, format: SaveFormat.WEBP });
      const body = await (await fetch(out.uri)).arrayBuffer();
      const path = `${profile.id}/cover-${Date.now()}.webp`;
      const { error } = await supabase.storage.from('covers').upload(path, body, { contentType: 'image/webp' });
      if (error) throw error;
      await rpc(supabase, 'set_room_cover', { p_path: path });
      track('cover_set', {});
      room.reload();
    } catch (e) {
      Alert.alert('Could not add cover', friendlyError(e));
    } finally {
      setUploading(false);
    }
  };
  const cover = room.data?.cover_url ?? null;

  // Voice parties publish the mic only, so they don't need the camera.
  const voiceOnly = room.data?.mode === 'voice';
  const needsPermission = (!voiceOnly && !camera?.granted) || !mic?.granted;
  const canAsk = (voiceOnly || camera?.canAskAgain !== false) && mic?.canAskAgain !== false;
  const requestPerms = useCallback(async () => {
    if (!voiceOnly) await requestCamera();
    await requestMic();
  }, [voiceOnly, requestCamera, requestMic]);

  // Ask for camera/mic as soon as this tab needs them, instead of waiting for a tap on our own
  // "Allow" card: the host sees the OS/browser prompt the moment they land here.
  const autoRequested = useRef(false);
  useEffect(() => {
    if (!focused || autoRequested.current || needsVerification || !room.data || room.data.status === 'live') return;
    if (!needsPermission || !canAsk) return;
    autoRequested.current = true;
    void requestPerms();
  }, [focused, needsVerification, room.data, needsPermission, canAsk, requestPerms]);

  let state: ViewState = { kind: 'success' };
  if (!profile) {
    state = offline ? { kind: 'offline', onRetry: reloadProfile }
      : profileError ? { kind: 'error', error: profileError, onRetry: reloadProfile }
      : { kind: 'loading' };
  }
  else if (profile.status !== 'active') state = { kind: 'disabled', title: 'Going live is paused', body: 'Your account is currently restricted. Check Messages for details.' };
  else if (host && host.status !== 'active') state = { kind: 'disabled', title: 'Hosting suspended', body: 'Contact support or your agency for details.' };
  // Permissions matter only for starting a live: a host who is already live always reaches End live.
  else if (!needsVerification && room.data && room.data.status !== 'live' && needsPermission && canAsk) {
    state = {
      kind: 'permission',
      title: voiceOnly ? 'Microphone' : 'Camera & microphone',
      body: voiceOnly ? `${brand.name} needs your microphone for a voice party.` : `${brand.name} needs your camera and microphone to broadcast.`,
      onGrant: requestPerms,
    };
  } else if (!needsVerification && room.data && room.data.status !== 'live' && needsPermission) {
    state = Platform.OS === 'web'
      ? {
        kind: 'permission',
        title: 'Permissions blocked',
        body: voiceOnly ? `Allow the microphone for ${brand.name} in your browser's site settings, then reload.` : `Allow the camera and microphone for ${brand.name} in your browser's site settings, then reload.`,
        grantTitle: 'Reload',
        onGrant: () => globalThis.location?.reload(),
      }
      : {
        kind: 'permission',
        title: 'Permissions blocked',
        body: voiceOnly ? `Turn on the microphone for ${brand.name} in your phone settings.` : `Turn on the camera and microphone for ${brand.name} in your phone settings.`,
        grantTitle: 'Open settings',
        onGrant: () => void Linking.openSettings(),
      };
  }

  if (state.kind === 'success' && !needsVerification && !room.data) {
    state = room.error ? { kind: 'error', error: room.error, onRetry: room.reload } : { kind: 'loading' };
  }
  const ready = !needsVerification && !!room.data && room.data.status !== 'live';
  const lc = liveColors;

  // The camera screen is full screen like other live apps: no tab bar, a close button instead.
  const fullScreen = state.kind === 'success' && ready;
  const tabBarStyleRef = useRef(tabBarStyle);
  useEffect(() => { tabBarStyleRef.current = tabBarStyle; });
  useEffect(() => {
    navigation.setOptions({ tabBarStyle: fullScreen ? { display: 'none' } : tabBarStyleRef.current });
  }, [navigation, fullScreen]);

  if (state.kind === 'success' && ready) {
    const mode = room.data?.mode ?? 'live';
    return (
      <View style={{ flex: 1, backgroundColor: '#000000' }}>
        {focused && <StatusBar style="light" />}
        {focused && !voiceOnly && camera?.granted ? (
          <CameraView facing={facing === 'environment' ? 'back' : 'front'} style={StyleSheet.absoluteFill} />
        ) : (
          <LinearGradient colors={['#0A1B24', '#000000']} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 10 }]}>
            <Ionicons name={voiceOnly ? 'mic' : 'videocam-outline'} size={40} color="rgba(255,255,255,0.3)" />
            <Text variant="caption" color="rgba(255,255,255,0.4)" style={{ letterSpacing: 1 }}>{voiceOnly ? 'AUDIO LIVE · VOICE ONLY' : 'CAMERA PREVIEW'}</Text>
          </LinearGradient>
        )}
        {/* Figma "Go Live screen · A · Clean glass": the camera stays clear; a slim glass bar with the cover
            and title on top, category chips under it, round tools down the right, modes + Go LIVE at the bottom. */}
        <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']} locations={[0, 0.3, 0.6, 1]} style={StyleSheet.absoluteFill} />
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, justifyContent: 'space-between' }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 4, gap: 12 }}>
            <View style={{ borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(18,20,23,0.6)' }}>
              <GlassBlur intensity={30} tint="dark" />
              <Row gap={12} style={{ padding: 8 }}>
                <Pressable onPress={pickCover} disabled={uploading || offline} accessibilityRole="button" accessibilityLabel={cover ? 'Edit cover picture' : 'Add cover picture, required'}
                  style={{ width: 56, height: 56, borderRadius: 8, overflow: 'hidden', backgroundColor: lc.surfaceRaised, alignItems: 'center', justifyContent: 'center', borderWidth: cover ? 0 : 2, borderStyle: 'dashed', borderColor: c.primary }}>
                  {cover ? (
                    <Pop key={cover} from={0.7}><Image source={cover} style={{ width: 56, height: 56 }} contentFit="cover" /></Pop>
                  ) : (
                    <Ionicons name={uploading ? 'cloud-upload-outline' : 'image-outline'} size={22} color={c.primary} />
                  )}
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center' }}>
                    <Text variant="caption" color="#fff" style={{ fontSize: 10, fontWeight: '700' }}>{uploading ? '…' : cover ? 'Edit' : 'Add'}</Text>
                  </View>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <TextInput
                    value={title}
                    onChangeText={setTitle}
                    placeholder="Add a title…"
                    placeholderTextColor="rgba(255,255,255,0.5)"
                    maxLength={80}
                    accessibilityLabel="Stream title"
                    style={{ color: '#fff', fontFamily: fonts.bold, fontSize: 18, minHeight: 30, paddingVertical: 2 }}
                  />
                  <Text variant="caption" color={cover ? 'rgba(255,255,255,0.55)' : c.primary}>
                    {cover ? 'Tap to change cover' : 'Add a cover to go live: it shows on Home'}
                  </Text>
                </View>
                <Pressable onPress={() => router.navigate('/')} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}
                  style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="close" size={22} color="#fff" />
                </Pressable>
              </Row>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {CATEGORIES.map((cat) => {
                const on = category === cat;
                return (
                  <Pressable key={cat} onPress={() => setCategory(cat)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Category ${categoryLabel(cat)}`}
                    style={{ borderRadius: 999, overflow: 'hidden', borderWidth: on ? 0 : 1, borderColor: 'rgba(255,255,255,0.2)' }}>
                    {on ? (
                      <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                        <Text color="#fff" style={{ fontWeight: '700', fontSize: 13, paddingHorizontal: 12, lineHeight: 34 }}># {categoryLabel(cat)}</Text>
                      </LinearGradient>
                    ) : (
                      <View style={{ backgroundColor: 'rgba(18,20,23,0.55)' }}>
                        <Text color="#fff" style={{ fontWeight: '700', fontSize: 13, paddingHorizontal: 12, lineHeight: 34 }}># {categoryLabel(cat)}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Round tools down the right side. */}
          <View style={{ position: 'absolute', right: 12, top: '40%', gap: 18, alignItems: 'center' }}>
            {!voiceOnly && <SideTool icon="camera-reverse-outline" label="Flip" gradient={c.gradient} onPress={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} />}
            <SideTool icon="image-outline" label="Cover" gradient={c.gradient} onPress={pickCover} />
            {isHost && <SideTool icon="stats-chart-outline" label="Center" gradient={c.gradient} onPress={() => router.push('/host/dashboard')} />}
          </View>

          <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 14 }}>
            {voiceOnly && (
              <View accessibilityRole="radiogroup" accessibilityLabel="Seat layout" style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
                {([['spotlight', 'Spotlight', 'grid-outline'], ['round', 'Round table', 'ellipse-outline']] as const).map(([key, label, icon]) => {
                  const on = (room.data?.partyLayout ?? 'spotlight') === key;
                  const pill = (
                    <Row gap={6} style={{ paddingHorizontal: 14, minHeight: 40, borderRadius: 999, backgroundColor: on ? undefined : 'rgba(0,0,0,0.35)' }}>
                      <Ionicons name={icon} size={16} color="#fff" />
                      <Text color="#fff" style={{ fontWeight: '700' }}>{label}</Text>
                    </Row>
                  );
                  return (
                    <Pressable key={key} onPress={() => void changeLayout(key)} disabled={busy || on} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${label} seats`}>
                      {on ? <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 999 }}>{pill}</LinearGradient> : pill}
                    </Pressable>
                  );
                })}
              </View>
            )}
            <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: 28 }}>
              {LIVE_MODES.map((m) => {
                const on = mode === m.key;
                const circle = (
                  <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? undefined : 'rgba(18,20,23,0.6)', borderWidth: on ? 0 : 1, borderColor: 'rgba(255,255,255,0.2)' }}>
                    <Ionicons name={m.icon} size={22} color="#fff" />
                  </View>
                );
                return (
                  <Pressable key={m.key} onPress={() => void changeMode(m.key)} disabled={busy || on} accessibilityRole="tab" accessibilityLabel={m.a11y} accessibilityState={{ selected: on }} hitSlop={8} style={{ alignItems: 'center', gap: 6 }}>
                    {on ? <LinearGradient colors={c.gradient} style={{ borderRadius: 24 }}>{circle}</LinearGradient> : circle}
                    <Text color={on ? '#fff' : 'rgba(255,255,255,0.7)'} style={{ fontWeight: on ? '700' : '500', fontSize: 14, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 }}>{m.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable onPress={goLive} disabled={busy || offline || !cover || uploading} accessibilityRole="button"
              accessibilityLabel={cover ? 'Go live' : 'Add a cover to go live'} accessibilityState={{ disabled: busy || offline || !cover || uploading, busy }}
              style={{ opacity: offline || !cover || uploading ? 0.55 : 1 }}>
              <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                style={{ height: 52, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                {busy && <ActivityIndicator color={c.primaryText} />}
                <Ionicons name="radio" size={18} color={c.primaryText} />
                <Text variant="label" color={c.primaryText} style={{ fontSize: 17 }}>{cover ? 'Go live' : 'Add a cover to go live'}</Text>
              </LinearGradient>
            </Pressable>
            {offline && <Text variant="bodySmall" color={lc.textMuted} style={{ textAlign: 'center', marginTop: -6 }}>You need a connection to go live.</Text>}
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <Screen>
      <StateView state={state}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: tabSpace + 16, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          <FadeIn style={{ borderRadius: 22, overflow: 'hidden' }}>
            <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 20, gap: 6 }}>
              <Row gap={8}>
                <Ionicons name="videocam" size={22} color={c.primaryText} />
                <Text variant="h1" color={c.primaryText}>Go live</Text>
              </Row>
              <Text color="rgba(0,19,31,0.78)">
                {needsVerification ? 'Finish verification to unlock streaming.' : `You're live now.`}
              </Text>
            </LinearGradient>
          </FadeIn>

          {needsVerification ? (
            <FadeIn delay={80}><HostVerificationCard status={verification} onChanged={() => void reloadProfile()} /></FadeIn>
          ) : (
            <FadeIn delay={80}>
            <Card style={{ gap: 12 }}>
              <Row gap={10}>
                <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: `${c.success}22`, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="radio" size={16} color={c.success} />
                </View>
                <Text variant="h3">{"You're live"}</Text>
              </Row>
              <Text muted>{room.data?.title}</Text>
              <Button
                title="Return to stream"
                onPress={() => (room.data?.mode !== 'live' && room.data?.id
                  ? router.push({ pathname: '/party/[roomId]', params: { roomId: room.data.id } })
                  : router.push('/host/live'))}
              />
              {/* Always reachable, even when the live screen can't connect. */}
              <Button title="End live" variant="ghost" loading={busy} onPress={() => confirmAction('End your live?', 'Everyone watching will be disconnected.', 'End live', () => void endLive())} />
            </Card>
            </FadeIn>
          )}
        </ScrollView>
      </StateView>
    </Screen>
  );
}
