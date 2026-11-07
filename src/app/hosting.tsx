import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { brand } from '@/lib/brand';
import { FadeIn } from '@/components/Motion';
import { StateView } from '@/components/StateView';
import { Button, Card, HostBadge, Row, Screen, Text, type IconName } from '@/components/ui';
import { useOffline, useRealtime } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useTheme } from '@/lib/theme';

const REQUIREMENTS: { icon: IconName; text: string }[] = [
  { icon: 'person-outline', text: 'You are 18 or older' },
  { icon: 'card-outline', text: 'Your own original CNIC — not expired, no photocopies or screenshots' },
  { icon: 'call-outline', text: 'A Pakistani mobile number (+92 3XX XXXXXXX)' },
  { icon: 'business-outline', text: `The 4-digit agency code from the ${brand.name} agency you host with — ask your agency for it, you can't continue without one` },
  { icon: 'camera-outline', text: 'A phone camera for 3 photos: CNIC front, CNIC back, and your face holding your CNIC' },
  { icon: 'sunny-outline', text: 'Good light and about 3 minutes' },
];

const TIPS = [
  'Type your name and CNIC number exactly as printed on the card.',
  'Enter your agency’s 4-digit code exactly as they gave it (e.g. 4821).',
  'No glare: tilt the card away from lamps and windows, and fit all 4 corners in the photo.',
  'For the face photo, hold your CNIC next to your face; remove sunglasses, hats and masks.',
];

/** Creator Center · Verification (Figma option A · Timeline): the 3 steps with ticks, what to have ready, tips, and the next action. */
export default function HostingScreen() {
  const { c } = useTheme();
  const offline = useOffline();
  const { profile, host, error, reload } = useProfile();

  // Didit results arrive as a notification; refresh when one lands.
  useRealtime('notifications', profile ? `user_id=eq.${profile.id}` : undefined, (p) => {
    if ((p.new as { type?: string }).type === 'verification') void reload();
  }, !!profile);

  if (!profile) return <Screen edges={[]}><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;

  const status = host?.verification_status ?? 'unverified';
  const approved = status === 'approved';

  const openDidit = () => router.push('/verify-form');
  // Suspended hosts keep their approval: they get the status, not another Didit check.
  const cta = !host
    ? { title: 'Start verification', onPress: openDidit, loading: false }
    : approved
      ? host.status === 'active'
        ? { title: 'Open Creator Center', onPress: () => router.replace('/host/dashboard'), loading: false }
        : { title: 'Contact support', onPress: () => router.push('/support'), loading: false }
      : status === 'in_review'
        ? { title: 'Refresh status', onPress: () => void reload(), loading: false }
        : { title: status === 'declined' ? 'Try again' : host ? 'Continue verification' : 'Start verification', onPress: openDidit, loading: false };

  const declined = status === 'declined';
  // Timeline (Figma "Verification pages · 3 options", picked A · Timeline, 7 Nov): 0 = submit, 1 = review, 2 = approved.
  const current = approved ? 3 : status === 'unverified' || !host ? 0 : 1;
  const head = approved
    ? { title: 'You are verified 🎉', sub: 'Creator Center is open. Go live any time.' }
    : declined
      ? { title: 'Not approved this time', sub: 'Fix the reason below and send it again. Trying again is free.' }
      : current === 1
        ? { title: 'We are checking your ID', sub: 'Usually within a day. We will send you a notification.' }
        : { title: 'Become a verified host', sub: 'Three quick steps. Then Creator Center opens and you can go live and earn from gifts.' };
  const steps = [
    { title: 'Submit your ID', sub: 'CNIC photos and a face photo, with Didit' },
    { title: 'Review', sub: declined ? 'Not approved: a CNIC photo was blurred, cut off or expired, the face photo was too dark, or the details didn’t match the card' : 'We check it, usually within a day' },
    { title: 'Approved', sub: 'Creator Center and Go live unlock' },
  ];

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <FadeIn style={{ gap: 6 }}>
          <Row gap={8}>
            <Text variant="h1" style={{ flexShrink: 1 }}>{head.title}</Text>
            {approved && <HostBadge withText />}
          </Row>
          <Text muted>{head.sub}</Text>
        </FadeIn>

        <FadeIn delay={60}>
          <Card style={{ gap: 0, paddingVertical: 6 }}>
            {steps.map((st, i) => {
              const done = i < current || approved;
              const bad = declined && i === 1;
              const now = !done && !bad && i === current;
              const label = `${st.title}: ${bad ? 'not approved' : done ? 'done' : now ? 'now' : 'later'}`;
              return (
                <View key={st.title} accessible accessibilityLabel={label} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 10 }}>
                  {now ? (
                    <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
                      <Text variant="label" color={c.primaryText}>{i + 1}</Text>
                    </LinearGradient>
                  ) : (
                    <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: bad ? c.danger : done ? c.success : c.surfaceRaised }}>
                      {bad ? <Ionicons name="alert" size={16} color="#fff" /> : done ? <Ionicons name="checkmark" size={16} color="#fff" /> : <Text variant="label" color={c.textFaint}>{i + 1}</Text>}
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label" color={done || now || bad ? c.text : c.textFaint}>{st.title}</Text>
                    <Text variant="caption" color={bad ? c.danger : c.textMuted}>{st.sub}</Text>
                  </View>
                </View>
              );
            })}
          </Card>
        </FadeIn>

        {(current === 0 || declined) && (
          <>
            <FadeIn delay={120}>
              <Section title="Have these ready">
                {REQUIREMENTS.map((r) => (
                  <Row key={r.text} gap={10} style={{ alignItems: 'flex-start' }}>
                    <Ionicons name={r.icon} size={18} color={c.gold} style={{ paddingTop: 2 }} />
                    <Text style={{ flex: 1 }}>{r.text}</Text>
                  </Row>
                ))}
              </Section>
            </FadeIn>
            <FadeIn delay={180}>
              <Section title="Tips to pass first time">
                {TIPS.map((t) => (
                  <Row key={t} gap={10} style={{ alignItems: 'flex-start' }}>
                    <Ionicons name="checkmark" size={18} color={c.success} style={{ paddingTop: 2 }} />
                    <Text style={{ flex: 1 }}>{t}</Text>
                  </Row>
                ))}
              </Section>
            </FadeIn>
          </>
        )}
      </ScrollView>

      {/* Pinned footer: the action stays in place while the instructions scroll. */}
      <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 8, borderTopWidth: 1, borderTopColor: c.divider, backgroundColor: c.background }}>
        <View style={{ maxWidth: 640, width: '100%', alignSelf: 'center', gap: 8 }}>
          <Button title={cta.title} onPress={cta.onPress} loading={cta.loading} disabled={offline} style={{ minHeight: 54, width: '100%' }} />
          {declined && <Button title="Contact support" variant="outline" onPress={() => router.push('/support')} style={{ width: '100%' }} />}
          {offline && <Text variant="caption" muted style={{ textAlign: 'center' }}>You need a connection to continue.</Text>}
        </View>
      </View>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card style={{ gap: 12 }}>
      <Text variant="h3">{title}</Text>
      {children}
    </Card>
  );
}
