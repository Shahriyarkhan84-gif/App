import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { FadeIn } from '@/components/Motion';
import { StateView } from '@/components/StateView';
import { Button, Card, Row, Screen, Text } from '@/components/ui';
import { useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useAgencyMember } from '@/lib/useAgencyMember';
import { useTheme } from '@/lib/theme';

const SUNSET = ['#0EA5E9', '#2DD4BF'] as const;

/** Agency hub (Figma "Agency · Hosts & users"): apply to create an agency. The "Join an agency" card is hidden (owner, 6 Nov); /join-agency still exists. */
export default function AgencyHubScreen() {
  const { c } = useTheme();
  const offline = useOffline();
  const { profile, error, reload } = useProfile();
  const agencyMember = useAgencyMember();

  if (!profile) {
    return <Screen edges={[]}><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;
  }
  const staff = profile.role === 'AGENCY_ADMIN' || profile.role === 'AGENCY_MEMBER' || agencyMember;
  if (profile.age_check === 'minor') {
    return <Screen edges={[]}><StateView state={{ kind: 'disabled', title: 'Agencies are 18+', body: 'Agencies are for people 18 or older.' }} /></Screen>;
  }

  const paths = [
    {
      key: 'create', colors: SUNSET, icon: 'create' as const, title: 'Create an agency', tag: 'Anyone 18+', tagColor: '#2DD4BF',
      body: 'Recruit hosts and earn a commission on their beans.',
      cta: 'Apply to create', variant: 'secondary' as 'primary' | 'secondary', ctaIcon: 'create-outline' as const, go: () => router.push('/create-agency'),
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

      </ScrollView>
    </Screen>
  );
}
