import { useAuth, useReverification, useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Card, ListRow, Row, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { deviceDetail, deviceName } from '@/lib/devices';
import { useAsync } from '@/lib/hooks';
import { maskEmail, maskPhone } from '@/lib/mask';
import { useTheme } from '@/lib/theme';

// One colour per row's icon tile (Figma "Account management · I", without the profile block).
const TINT = { email: '#38BDF8', phone: '#34D399', linked: '#F59E0B', password: '#5AA2F0', twoStep: '#22C55E' };

/**
 * Settings → Account management (design I · Centered profile, without the profile, 5 Nov 2026):
 * one list of sign-in rows (each opens its own page), then the devices you're signed in on, each
 * with Sign out, then Delete account.
 */
export default function AccountScreen() {
  const { user } = useUser();
  const { sessionId } = useAuth();
  const { c } = useTheme();
  const reverify = useReverifySheet();
  const [signingOut, setSigningOut] = useState<string | null>(null);
  const sessions = useAsync(async () => {
    if (!user) return [];
    const all = await user.getSessions();
    // This device first, then most recently used.
    return all.filter((s) => s.status === 'active')
      .sort((a, b) => (a.id === sessionId ? -1 : b.id === sessionId ? 1 : b.lastActiveAt.getTime() - a.lastActiveAt.getTime()));
  }, [user?.id, sessionId]);
  // Signing a device out is a sensitive action: Clerk may ask "Confirm it's you" first.
  const revoke = useReverification((id: string) => sessions.data!.find((s) => s.id === id)!.revoke(), { onNeedsReverification: reverify.onNeedsReverification });

  if (!user) return <Screen edges={['bottom']}><View /></Screen>;

  const email = user.primaryEmailAddress?.emailAddress;
  const phone = user.phoneNumbers.find((p) => p.verification?.status === 'verified')?.phoneNumber;
  const providers = ['google', 'apple'].filter((p) => user.externalAccounts.some((a) => a.provider.replace(/^oauth_/, '') === p));
  const sectionTitle = (t: string) => <Text variant="caption" faint style={{ textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: '700', marginLeft: 4 }}>{t}</Text>;

  const signOut = (id: string, name: string) =>
    Alert.alert(`Sign out ${name}?`, 'That device will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out', style: 'destructive', onPress: async () => {
          setSigningOut(id);
          try {
            await revoke(id);
            sessions.reload();
          } catch (e) {
            const msg = clerkErrorMessage(e);
            if (!/cancel/i.test(msg)) Alert.alert('Could not sign out', msg);
          } finally {
            setSigningOut(null);
          }
        },
      },
    ]);

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <View style={{ gap: 8 }}>
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            <ListRow icon="at" tint={TINT.email} label="Email" value={email ? maskEmail(email) : 'Add'} valueColor={email ? undefined : c.primary} onPress={() => router.push('/account/email')} />
            <ListRow icon="call-outline" tint={TINT.phone} label="Phone number" value={phone ? maskPhone(phone) : 'Add'} valueColor={phone ? undefined : c.primary} onPress={() => router.push('/account/phone')} />
            <ListRow icon="logo-google" tint={TINT.linked} label="Google & Apple"
              value={providers.length ? providers.map((p) => (p === 'google' ? 'Google connected' : 'Apple connected')).join(' · ') : 'Connect'}
              valueColor={providers.length ? undefined : c.primary} onPress={() => router.push('/account/linked')} />
            <ListRow icon="key-outline" tint={TINT.password} label="Password" value={user.passwordEnabled ? 'Change' : 'Set'}
              valueColor={user.passwordEnabled ? undefined : c.primary} onPress={() => router.push('/account/password')} />
            <ListRow icon="shield-checkmark-outline" tint={TINT.twoStep} label="Two-step verification" value={user.twoFactorEnabled ? 'On' : 'Off'}
              valueColor={user.twoFactorEnabled ? c.success : c.primary} onPress={() => router.push('/account/two-step')} last />
          </Card>
          <Text variant="caption" muted style={{ marginLeft: 4 }}>Two ways to sign in keep you safe if you lose one. We never ask for codes or passwords by message.</Text>
        </View>

        <View style={{ gap: 8 }}>
          {sectionTitle('Signed in on')}
          <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
            {sessions.loading && !sessions.data ? (
              <View style={{ padding: 18, alignItems: 'center' }}><ActivityIndicator color={c.primary} /></View>
            ) : sessions.error ? (
              <Pressable onPress={sessions.reload} accessibilityRole="button" style={{ padding: 16 }}>
                <Text variant="caption" muted>Couldn’t load your devices. Tap to try again.</Text>
              </Pressable>
            ) : !sessions.data?.length ? (
              <Text variant="caption" muted style={{ padding: 16 }}>No devices found.</Text>
            ) : (
              sessions.data.map((s, i) => {
                const current = s.id === sessionId;
                const name = deviceName(s.latestActivity);
                return (
                  <Row key={s.id} gap={12} style={{ minHeight: 60, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: i === sessions.data!.length - 1 ? 0 : 1, borderBottomColor: c.divider }}>
                    <Ionicons name={s.latestActivity?.isMobile ? 'phone-portrait-outline' : 'laptop-outline'} size={22} color={c.textMuted} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontWeight: '500' }} numberOfLines={1}>{name}</Text>
                      <Text variant="caption" color={current ? c.primary : undefined} muted={!current} numberOfLines={1}>{deviceDetail(s.latestActivity, s.lastActiveAt, current)}</Text>
                    </View>
                    {!current && (
                      signingOut === s.id ? <ActivityIndicator color={c.danger} /> : (
                        <Pressable onPress={() => signOut(s.id, name)} accessibilityRole="button" accessibilityLabel={`Sign out ${name}`} hitSlop={8}>
                          <Text variant="caption" color={c.danger} style={{ fontWeight: '700' }}>Sign out</Text>
                        </Pressable>
                      )
                    )}
                  </Row>
                );
              })
            )}
          </Card>
          <Text variant="caption" muted style={{ marginLeft: 4 }}>Don’t recognise a device? Sign it out, then change your password.</Text>
        </View>

        <Pressable onPress={() => router.push('/delete-account')} accessibilityRole="button" style={{ alignSelf: 'center', padding: 12 }}>
          <Text color={c.danger} style={{ fontWeight: '700' }}>Delete account</Text>
        </Pressable>
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
