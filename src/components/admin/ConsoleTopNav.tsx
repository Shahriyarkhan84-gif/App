import { useAuth } from '@clerk/clerk-expo';

import { PressScale } from '@/components/Motion';
import { Avatar, Row, Text } from '@/components/ui';
import { confirmAction } from '@/lib/alert';
import { useProfile } from '@/lib/profile';
import { staffAuthClient } from '@/lib/staffAuth';
import { fonts, useTheme } from '@/lib/theme';
import { displayName } from '@/lib/types';

/** Top nav bar for every console: logo, console title, and a profile chip that signs out — the shell
 * shared by owner/admin/agency/reseller (owner, 18 Dec 2026, management-architecture redesign).
 * Kept out of `Dashboard.tsx` on purpose: it's the only piece that needs Clerk, and `Dashboard.test.ts`
 * imports `Dashboard.tsx` for its pure nav functions without a Clerk mock.
 * Signs out of both: a staff account can be on either Clerk or Supabase Auth (31 Dec 2026), and this
 * had only ever called Clerk's, so a Supabase-Auth staff session had no way to sign out at all. */
export function ConsoleTopNav({ title }: { title: string }) {
  const { c } = useTheme();
  const { signOut } = useAuth();
  const { profile } = useProfile();
  const signOutEverywhere = () => {
    void signOut();
    void staffAuthClient.auth.signOut({ scope: 'local' });
  };
  return (
    <Row style={{ height: 64, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.surfaceRaised }}>
      <Row gap={14}>
        <Text color={c.accent} style={{ fontFamily: fonts.brand, fontSize: 22, lineHeight: 26 }}>zynalive</Text>
        <Text variant="label" color={c.textMuted}>{title}</Text>
      </Row>
      <PressScale onPress={() => confirmAction('Sign out?', 'You can sign back in any time.', 'Sign out', signOutEverywhere, { name: 'log-out-outline', tint: '#FF9868' })}
        accessibilityRole="button" accessibilityLabel="Sign out" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Avatar uri={profile?.avatar_url ?? null} name={profile ? displayName(profile) : null} size={32} />
        <Text variant="label" color={c.text}>{profile ? displayName(profile) : 'Profile'}</Text>
      </PressScale>
    </Row>
  );
}
