import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { ScrollView, View } from 'react-native';

import { FadeIn } from '@/components/Motion';
import { Button, Card, Screen, Text } from '@/components/ui';
import { openPortal, type Portal, portalUrl } from '@/lib/portals';
import { useTheme } from '@/lib/theme';

const COPY: Record<Portal, { title: string; body: string; icon: 'business' | 'storefront' | 'speedometer' | 'shield' }> = {
  agency: { title: 'Agency portal', body: 'Manage your hosts, code, applications, diamond balance and withdrawals on the web.', icon: 'business' },
  admin: { title: 'Admin console', body: 'Users, hosts, live rooms, payments, refunds, withdrawals, reports and settings, on a bigger screen.', icon: 'speedometer' },
  reseller: { title: 'Reseller center', body: 'Send diamonds to buyers and see your stock and history on the web.', icon: 'storefront' },
  owner: { title: 'Owner console', body: 'Everything in the admin console, plus admins & staff and security — for the owner only.', icon: 'shield' },
};

/** Shown in the phone app where a portal used to be: the portal now has its own web address. */
export function PortalOnWeb({ portal }: { portal: Portal }) {
  const { c } = useTheme();
  const copy = COPY[portal];
  const url = portalUrl(portal);
  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <FadeIn>
          <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}>
            <LinearGradient colors={['#E11D5A', '#D92D4E', '#C2410C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={copy.icon} size={32} color="#FFFFFF" />
            </LinearGradient>
            <Text variant="h2">{copy.title}</Text>
            <Text muted style={{ textAlign: 'center' }}>{copy.body}</Text>
            <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
              <Text variant="label" selectable color={c.primary}>{url.replace('https://', '')}</Text>
            </View>
          </Card>
        </FadeIn>
        <Button title={`Open ${copy.title.toLowerCase()}`} onPress={() => void openPortal(portal)}
          icon={<Ionicons name="open-outline" size={18} color={c.primaryText} />} />
        <Text variant="caption" muted style={{ textAlign: 'center' }}>Sign in there with the same account you use in the app.</Text>
      </ScrollView>
    </Screen>
  );
}
