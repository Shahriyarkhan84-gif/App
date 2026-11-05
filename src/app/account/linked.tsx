import { useReverification, useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Button, Card, Row, Screen, Text, type IconName } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { maskEmail } from '@/lib/mask';
import { useTheme } from '@/lib/theme';

type Provider = 'google' | 'apple';
const PROVIDERS: { id: Provider; label: string; icon: IconName }[] = [
  { id: 'google', label: 'Google', icon: 'logo-google' },
  { id: 'apple', label: 'Apple', icon: 'logo-apple' },
];

/** Account management → Google & Apple: link either to this account (Clerk opens the provider, then returns here). */
export default function LinkedAccountsScreen() {
  const { user } = useUser();
  const { c } = useTheme();
  const reverify = useReverifySheet();
  const [busy, setBusy] = useState<Provider | null>(null);
  const createExternalAccount = useReverification(
    (args: { strategy: 'oauth_google' | 'oauth_apple'; redirectUrl: string }) => user!.createExternalAccount(args),
    { onNeedsReverification: reverify.onNeedsReverification },
  );
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;
  const linked = (p: Provider) => user.externalAccounts.find((a) => a.provider.replace(/^oauth_/, '') === p);

  const connect = async (p: Provider) => {
    setBusy(p);
    try {
      const redirectUrl = Platform.OS === 'web' ? `${window.location.origin}/account/linked` : AuthSession.makeRedirectUri({ path: 'account/linked' });
      const account = await createExternalAccount({ strategy: `oauth_${p}`, redirectUrl });
      const url = account.verification?.externalVerificationRedirectURL?.href;
      if (url && Platform.OS === 'web') return window.location.assign(url);
      if (url) await WebBrowser.openAuthSessionAsync(url, redirectUrl);
      await user.reload();
    } catch (e) {
      const msg = clerkErrorMessage(e);
      if (!/cancel/i.test(msg)) Alert.alert(`Could not connect ${p === 'google' ? 'Google' : 'Apple'}`, msg);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
          {PROVIDERS.map((p, i) => {
            const a = linked(p.id);
            return (
              <Row key={p.id} style={{ minHeight: 64, paddingHorizontal: 16, borderBottomWidth: i < PROVIDERS.length - 1 ? 1 : 0, borderBottomColor: c.divider }}>
                <Ionicons name={p.icon} size={22} color={c.text} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '600' }}>{p.label}</Text>
                  {a && <Text variant="caption" muted>{a.emailAddress ? maskEmail(a.emailAddress) : 'Connected'}</Text>}
                </View>
                {a ? <Ionicons name="checkmark-circle" size={20} color={c.success} />
                  : <Button title="Connect" size="sm" variant="secondary" loading={busy === p.id} onPress={() => void connect(p.id)} />}
              </Row>
            );
          })}
        </Card>
        <Text variant="caption" muted>Connected accounts let you sign in with one tap. The staff portals (admin, agency, reseller) need a password instead.</Text>
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
