import { useClerk } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';

import { Button, Card, LargeTitleHeader, ListRow, Screen, Text } from '@/components/ui';
import { Alert, confirmAction } from '@/lib/alert';
import { brand } from '@/lib/brand';
import { clearSavedCache } from '@/lib/hooks';
import { canInstallIosProfile, IOS_PROFILE_PATH, isIosSafari } from '@/lib/install';
import { useI18n } from '@/lib/i18n';
import { useProfile } from '@/lib/profile';
import { unregisterPush } from '@/lib/push';
import { staffAuthClient } from '@/lib/staffAuth';
import { useSupabase } from '@/lib/supabase';
import { setPreference, usePreference, type ThemeMode, type VideoQuality } from '@/lib/preferences';
import { hasDarkModeSetting, useTheme } from '@/lib/theme';

export default function SettingsScreen() {
  const { signOut } = useClerk();
  const supabase = useSupabase();
  const { c } = useTheme();
  const { t } = useI18n();
  const { profile } = useProfile();

  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
  const build = Application.nativeBuildVersion;
  const themeMode = usePreference('themeMode');
  const videoQuality = usePreference('videoQuality');
  const who = { everyone: 'Everyone', followers: 'People I follow', nobody: 'No one' }[profile?.who_can_message ?? 'everyone'];

  const [picker, setPicker] = useState<'video' | 'theme' | null>(null);

  // Clears screens saved on this phone and cached pictures; sign-in and settings are kept.
  const cleanCache = () =>
    confirmAction('Clean cache?', 'Saved screens and pictures are removed from this device and load again from the internet. You stay signed in.', 'Clean', async () => {
      await Promise.all([clearSavedCache(), Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => {});
      Alert.alert('Cache cleaned', 'Screens and pictures will load fresh.');
    });

  // Downloads the install profile; iOS then asks to allow it and to finish in Settings.
  const installOnIphone = () => {
    if (!isIosSafari()) return Alert.alert(t('settings.installIphone'), t('settings.installIphone.safari'));
    window.location.href = IOS_PROFILE_PATH;
    setTimeout(() => Alert.alert(t('settings.installIphone'), t('settings.installIphone.steps')), 800);
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <LargeTitleHeader title="Settings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        {canInstallIosProfile() && (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.violetSurface }}>
              <Ionicons name="phone-portrait-outline" size={22} color={c.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="h3">{t('settings.installIphone')}</Text>
              <Text variant="caption" muted>{t('settings.installIphone.body')}</Text>
            </View>
            <Button title={t('settings.installIphone.button')} size="sm" onPress={installOnIphone} />
          </Card>
        )}

        <Section title="Account">
          <ListRow icon="lock-closed-outline" label="Privacy" value={`Messages: ${who}`} onPress={() => router.push('/privacy-settings')} />
          <ListRow icon="ban-outline" label="Blocked accounts" onPress={() => router.push('/blocked')} />
          <ListRow icon="shield-checkmark-outline" label="Account management" onPress={() => router.push('/account')} />
          <ListRow icon="phone-portrait-outline" label="Device manager" onPress={() => router.push('/account/devices')} last />
        </Section>

        <Section title="App">
          <ListRow icon="notifications-outline" label="Notifications" onPress={() => router.push('/notification-settings')} />
          <ListRow icon="videocam-outline" label="Video quality" value={VIDEO_LABELS[videoQuality]} onPress={() => setPicker('video')} last={!hasDarkModeSetting} />
          {hasDarkModeSetting && <ListRow icon="moon-outline" label="Dark mode" value={THEME_LABELS[themeMode]} onPress={() => setPicker('theme')} last />}
        </Section>

        <Section title="About">
          <ListRow icon="document-text-outline" label="Terms of Service" onPress={() => router.push('/terms')} />
          <ListRow icon="reader-outline" label={t('settings.privacy')} onPress={() => router.push('/privacy')} />
          <ListRow icon="help-circle-outline" label="Help & feedback" onPress={() => router.push('/support')} />
          <ListRow icon="information-circle-outline" label={`About ${brand.name}`} onPress={() => void WebBrowser.openBrowserAsync(`${brand.website.replace(/\/$/, '')}/about`)} />
          <ListRow icon="code-slash-outline" label="Open-source licences" onPress={() => router.push('/licences')} last />
        </Section>

        <Section title="This device">
          <ListRow icon="refresh-outline" label="Clean cache" onPress={cleanCache} last />
        </Section>

        <Button title={t('settings.signOut')} variant="secondary" style={{ backgroundColor: c.surfaceRaised, borderColor: c.violetBorder }}
          onPress={() => confirmAction(t('settings.signOut'), 'You can sign back in any time.', t('settings.signOut'), () => void unregisterPush(supabase).then(() => staffAuthClient.auth.signOut()).then(() => signOut()).then(() => router.replace('/')), { name: 'log-out-outline', tint: '#FF9868' })} />
        <Text variant="caption" faint style={{ textAlign: 'center' }}>{brand.name} {version}{build ? ` (${build})` : ''}</Text>
      </ScrollView>
      <ChoiceSheet visible={picker === 'video'} title="Video quality" note="How sharp live videos look on this device. Data saver uses less mobile data."
        options={VIDEO_LABELS} value={videoQuality} onPick={(q) => setPreference('videoQuality', q)} onClose={() => setPicker(null)} />
      <ChoiceSheet visible={picker === 'theme'} title="Dark mode" note="Live rooms always stay dark."
        options={THEME_LABELS} value={themeMode} onPick={(m) => setPreference('themeMode', m)} onClose={() => setPicker(null)} />
    </Screen>
  );
}

const VIDEO_LABELS: Record<VideoQuality, string> = { auto: 'Auto (recommended)', high: 'High', saver: 'Data saver' };
const THEME_LABELS: Record<ThemeMode, string> = { light: 'Light', dark: 'Dark', system: 'Use phone setting' };

function SectionTitle({ children }: { children: string }) {
  return <Text variant="caption" muted style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>{children}</Text>;
}

/** A titled group of rows on one frosted card. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle>{title}</SectionTitle>
      <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>{children}</Card>
    </View>
  );
}

/** Bottom sheet with one tick per choice (React Native's Alert shows only 3 buttons on Android). */
function ChoiceSheet<K extends string>({ visible, title, note, options, value, onPick, onClose }: {
  visible: boolean; title: string; note: string; options: Record<K, string>; value: K; onPick: (k: K) => void; onClose: () => void;
}) {
  const { c } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(2,6,23,0.45)' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 32, gap: 6, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Text variant="h3">{title}</Text>
        <Text variant="caption" muted style={{ marginBottom: 6 }}>{note}</Text>
        {(Object.keys(options) as K[]).map((k) => (
          <Pressable key={k} onPress={() => { onPick(k); onClose(); }} accessibilityRole="radio" accessibilityState={{ checked: k === value }}
            style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: c.divider }}>
            <Text style={{ flex: 1, fontWeight: k === value ? '700' : '500' }}>{options[k]}</Text>
            {k === value && <Ionicons name="checkmark" size={20} color={c.primary} />}
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}
