import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PressScale } from '@/components/Motion';
import { Button, Row, Sheet, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { invokeFn, rpc } from '@/lib/api';
import { COVER_NAMES, COVERS, type CoverName } from '@/lib/covers';
import { friendlyError } from '@/lib/errors';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

/**
 * Owner-only controls for one person, in the admin console's user card (moved off public profiles,
 * 5 Nov 2026): pinning to Home's Featured cards, the Home cover of a pinned ID, and resetting a staff
 * account's password (staff portals have no self-service reset). The blue tick is not given by hand any
 * more: it comes only from passing the ID check. The server checks the role too.
 */
export function OwnerControls({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const [busy, setBusy] = useState(false);
  const { data, reload } = useAsync(async () => {
    const [p, pin] = await Promise.all([
      supabase.from('profiles').select('verified_at').eq('id', userId).maybeSingle(),
      supabase.from('pinned_profiles').select('user_id').eq('user_id', userId).maybeSingle(),
    ]);
    return { verified: !!(p.data as { verified_at?: string | null } | null)?.verified_at, pinned: !!pin.data };
  }, [userId]);
  const run = async (fn: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await rpc(supabase, fn, { p_user: userId, ...args });
      reload();
      Alert.alert(done);
    } catch (e) {
      Alert.alert('Could not update', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  // Staff portals have no self-service reset: the admin sets a temporary password and passes it on privately.
  const [newPassword, setNewPassword] = useState<{ name: string | null; password: string } | null>(null);
  const resetPassword = () =>
    Alert.alert('Reset this password?', 'They are signed out everywhere and get a new temporary password from you. Only for staff accounts (agency, reseller, admin).', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset password', style: 'destructive', onPress: async () => {
          setBusy(true);
          try {
            setNewPassword(await invokeFn<{ name: string | null; password: string }>(supabase, 'admin-reset-password', { user_id: userId }));
          } catch (e) {
            Alert.alert('Could not reset', friendlyError(e));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  if (!data) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text variant="label">Home</Text>
      <Text variant="caption" muted>{data.verified ? 'Blue tick: yes (passed the ID check)' : 'Blue tick: no (only the ID check gives it)'}</Text>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        <Button title={data.pinned ? 'Unpin from Home' : 'Pin to Home'} size="sm" variant="secondary" loading={busy}
          onPress={() => void run('set_profile_pinned', { p_pinned: !data.pinned }, data.pinned ? 'Removed from Home' : 'Pinned to Home')} />
      </Row>
      {data.pinned && <PinnedCoverPicker userId={userId} />}
      <Text variant="label" style={{ marginTop: 6 }}>Staff sign-in</Text>
      <Row gap={8}>
        <Button title="Reset password" size="sm" variant="softDanger" loading={busy} onPress={resetPassword} />
      </Row>
      <Sheet visible={!!newPassword} onClose={() => setNewPassword(null)} title="New temporary password">
        {newPassword && (
          <View style={{ gap: 10 }}>
            <Text muted>Give this to {newPassword.name ?? 'them'} privately (in person or a private message). It is shown only once and stored nowhere. Ask them to change it after signing in.</Text>
            <Text selectable variant="h2" style={{ fontFamily: 'monospace', letterSpacing: 1 }}>{newPassword.password}</Text>
            <Button title="Done" onPress={() => setNewPassword(null)} />
          </View>
        )}
      </Sheet>
    </View>
  );
}

/** Owner: pick the cover this pinned ID shows on Home (Zynalive's own set; "Auto" uses theirs). */
function PinnedCoverPicker({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const { data, reload } = useAsync(async () => {
    const r = await supabase.from('pinned_profiles').select('cover').eq('user_id', userId).maybeSingle();
    return r.error ? undefined : ((r.data as { cover: string | null } | null)?.cover ?? null);
  }, [userId], `pinned-cover:${userId}`);
  if (data === undefined) return null; // server without covers yet
  const pick = async (cover: CoverName | null) => {
    setBusy(true);
    try {
      await rpc(supabase, 'set_pinned_cover', { p_user: userId, p_cover: cover });
      reload();
    } catch (e) {
      Alert.alert('Could not update', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 6 }}>
      <Text variant="caption" muted>Home cover</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <PressScale onPress={() => void pick(null)} disabled={busy} accessibilityRole="button" accessibilityLabel="Automatic cover" accessibilityState={{ selected: data === null }}
          style={{ width: 72, height: 54, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 2, borderColor: data === null ? c.primary : c.glassBorder }}>
          <Text variant="caption">Auto</Text>
        </PressScale>
        {COVER_NAMES.map((n) => (
          <PressScale key={n} onPress={() => void pick(n)} disabled={busy} accessibilityRole="button" accessibilityLabel={`Cover ${n.replace(/-/g, ' ')}`} accessibilityState={{ selected: data === n }}
            style={{ width: 72, height: 54, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: data === n ? c.primary : 'transparent' }}>
            <Image source={COVERS[n]} style={{ width: '100%', height: '100%' }} contentFit="cover" />
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}
