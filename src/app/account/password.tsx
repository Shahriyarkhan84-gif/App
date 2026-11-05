import { useReverification, useUser } from '@clerk/clerk-expo';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Button, Card, Input, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { useTheme } from '@/lib/theme';

/** Account management → Password: set one (accounts made with Google/Apple/phone) or change it. */
export default function PasswordScreen() {
  const { user } = useUser();
  const { c } = useTheme();
  const reverify = useReverifySheet();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const updatePassword = useReverification(
    (args: { newPassword: string; currentPassword?: string; signOutOfOtherSessions: boolean }) => user!.updatePassword(args),
    { onNeedsReverification: reverify.onNeedsReverification },
  );
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;
  const hasPassword = user.passwordEnabled;

  const save = async () => {
    setError(null);
    if (next.length < 8) return setError('Use at least 8 characters.');
    if (next !== again) return setError('The two new passwords are not the same.');
    setSaving(true);
    try {
      await updatePassword({ newPassword: next, ...(hasPassword ? { currentPassword: current } : {}), signOutOfOtherSessions: true });
      Alert.alert(hasPassword ? 'Password changed' : 'Password set', 'Other devices have been signed out.');
      router.back();
    } catch (e) {
      // Cancelling "Confirm it's you" also lands here; say nothing then.
      const msg = clerkErrorMessage(e);
      if (!/cancel/i.test(msg)) setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <Text muted>{hasPassword ? 'Change the password you sign in with.' : 'Add a password so you can also sign in with your email (needed for the staff portals).'}</Text>
        <Card style={{ padding: 16, gap: 12 }}>
          {hasPassword && <Input label="Current password" secureTextEntry autoComplete="current-password" value={current} onChangeText={setCurrent} />}
          <Input label="New password" secureTextEntry autoComplete="new-password" value={next} onChangeText={setNext} />
          <Input label="New password again" secureTextEntry autoComplete="new-password" value={again} onChangeText={setAgain} />
          {error && <Text variant="caption" color={c.danger}>{error}</Text>}
          <Button title={hasPassword ? 'Change password' : 'Set password'} onPress={() => void save()} loading={saving} disabled={!next || !again || (hasPassword && !current)} />
        </Card>
        <Text variant="caption" muted>At least 8 characters. Saving signs out your other devices. If we ask you to confirm it’s you, we send a code to your email or phone.</Text>
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
