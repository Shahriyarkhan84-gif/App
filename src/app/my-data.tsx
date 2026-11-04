import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';

import { FadeIn } from '@/components/Motion';
import { Button, Card, Row, Screen, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { brand } from '@/lib/brand';
import { friendlyError } from '@/lib/errors';
import { useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

const INCLUDED = [
  'Profile, photos and settings',
  'Diamonds, purchases, gifts sent and received',
  'Followers, following and your direct messages',
  'Your room chat, notifications and support tickets',
  'Host details, earnings and withdrawals (if you host)',
  'Agency requests and your videos',
];

/**
 * Settings → Privacy → Download my data (right of access and portability, docs/legal/03 and 07).
 * The website saves a JSON file; the phone app opens this page on the website, where the download works.
 */
export default function MyDataScreen() {
  const { c } = useTheme();
  const supabase = useSupabase();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const web = Platform.OS === 'web';

  const download = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const data = await rpc<Record<string, unknown>>(supabase, 'export_my_data');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${brand.name.toLowerCase()}-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(true);
    } catch (e) {
      setProblem(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  const openOnWeb = () => void Linking.openURL(`${brand.website.replace(/\/$/, '')}/my-data`);

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <FadeIn>
          <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 22 }}>
            <LinearGradient colors={['#6B52FF', '#338CFF', '#1AD1EB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={{ width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="download-outline" size={30} color="#FFFFFF" />
            </LinearGradient>
            <Text variant="h2">Download my data</Text>
            <Text muted style={{ textAlign: 'center' }}>Get a copy of the personal data {brand.name} holds about you, as one file you can keep or move to another service.</Text>
          </Card>
        </FadeIn>

        <Card style={{ gap: 10 }}>
          <Text variant="label">What&apos;s included</Text>
          {INCLUDED.map((t) => (
            <Row key={t} gap={10}>
              <Ionicons name="checkmark-circle" size={16} color={c.success} />
              <Text variant="bodySmall" style={{ flex: 1 }}>{t}</Text>
            </Row>
          ))}
          <Text variant="caption" muted>Card details are held by Stripe, Google or Apple, and ID photos are never stored, so they aren&apos;t in the file.</Text>
        </Card>

        {web ? (
          <Button title={done ? 'Downloaded · download again' : 'Download my data'} onPress={() => void download()} loading={busy} disabled={offline}
            icon={<Ionicons name="download-outline" size={18} color={c.primaryText} />} />
        ) : (
          <>
            <Button title="Download on the website" onPress={openOnWeb} disabled={offline}
              icon={<Ionicons name="open-outline" size={18} color={c.primaryText} />} />
            <Text variant="caption" muted style={{ textAlign: 'center' }}>Sign in there with the same account. The file saves to your phone&apos;s downloads.</Text>
          </>
        )}
        {!!problem && <Text variant="bodySmall" color={c.danger} style={{ textAlign: 'center' }}>{problem}</Text>}
        {done && <Text variant="caption" muted style={{ textAlign: 'center' }}>Keep the file safe: it contains your private messages. You can download up to 3 times a day.</Text>}
        <View style={{ height: 8 }} />
        <Text variant="caption" muted style={{ textAlign: 'center' }}>Something missing or wrong? Contact {brand.supportEmail} and we&apos;ll answer within 30 days.</Text>
      </ScrollView>
    </Screen>
  );
}
