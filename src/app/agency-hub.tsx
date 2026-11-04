import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { FadeIn } from '@/components/Motion';
import { StateView } from '@/components/StateView';
import { Button, Card, Row, Screen, Text } from '@/components/ui';
import { useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useTheme } from '@/lib/theme';

const AURORA = ['#6B52FF', '#338CFF', '#1AD1EB'] as const;
const SUNSET = ['#9947FF', '#FF6699'] as const;

/** Agency hub (Figma "Agency · Hosts & users"): join an agency as a host, or apply to create one. */
export default function AgencyHubScreen() {
  const { c } = useTheme();
  const offline = useOffline();
  const { profile, host, error, reload } = useProfile();

  if (!profile) {
    return <Screen edges={[]}><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;
  }
  const staff = profile.role === 'AGENCY_ADMIN' || profile.role === 'AGENCY_MEMBER';
  if (profile.age_check === 'minor') {
    return <Screen edges={[]}><StateView state={{ kind: 'disabled', title: 'Agencies are 18+', body: 'Agencies are for people 18 or older.' }} /></Screen>;
  }

  const paths = [
    {
      key: 'join', colors: AURORA, icon: 'people' as const, title: 'Join an agency', tag: 'Hosts', tagColor: c.primary,
      body: 'For hosts. Type the 4-digit code your agency gives you.',
      cta: host ? 'Join with a code' : 'Become a host first', variant: 'primary' as const,
      ctaIcon: 'people-outline' as const, go: () => router.push(host ? '/join-agency' : '/hosting'),
    },
    {
      key: 'create', colors: SUNSET, icon: 'create' as const, title: 'Create an agency', tag: 'Anyone 18+', tagColor: '#FF6BB8',
      body: 'Recruit hosts and earn a commission on their beans.',
      cta: 'Apply to create', variant: 'secondary' as const, ctaIcon: 'create-outline' as const, go: () => router.push('/create-agency'),
    },
  ];

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <FadeIn style={{ gap: 6 }}>
          <Text variant="h1">Grow with an agency</Text>
          <Text muted>Agencies coach hosts, run events and help with payouts. Pick what fits you.</Text>
        </FadeIn>

        {staff ? (
          <Card style={{ gap: 10 }}>
            <Text variant="h3">You run an agency</Text>
            <Text muted>Open your agency to see your hosts, code and earnings.</Text>
            <Button title="Open my agency" icon={<Ionicons name="business-outline" size={18} color={c.primaryText} />} onPress={() => router.replace('/agency')} />
          </Card>
        ) : paths.map((p, i) => (
          <FadeIn key={p.key} delay={60 + i * 60}>
            <Card style={{ gap: 14 }}>
              <Row gap={12} style={{ alignItems: 'flex-start' }}>
                <LinearGradient colors={p.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={p.icon} size={24} color="#FFFFFF" />
                </LinearGradient>
                <View style={{ flex: 1, gap: 4 }}>
                  <Row gap={8} style={{ flexWrap: 'wrap' }}>
                    <Text variant="h3">{p.title}</Text>
                    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: `${p.tagColor}29` }}>
                      <Text variant="caption" color={p.tagColor} style={{ fontWeight: '700' }}>{p.tag}</Text>
                    </View>
                  </Row>
                  <Text variant="bodySmall" muted>{p.body}</Text>
                </View>
              </Row>
              <Button title={p.cta} variant={p.variant} onPress={p.go} disabled={offline}
                icon={<Ionicons name={p.ctaIcon} size={18} color={p.variant === 'primary' ? c.primaryText : c.text} />} />
            </Card>
          </FadeIn>
        ))}

        {!staff && !host && <Text variant="caption" muted style={{ textAlign: 'center' }}>Not a host yet? Pass the host check first, then join an agency.</Text>}
      </ScrollView>
    </Screen>
  );
}
