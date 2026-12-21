import { useReverification, useUser } from '@clerk/clerk-expo';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { clerkErrorMessage } from '@/components/AuthForm';
import { useReverifySheet } from '@/components/ReverifySheet';
import { Button, Input, Row, Screen, Text } from '@/components/ui';
import { Alert } from '@/lib/alert';
import { maskEmail } from '@/lib/mask';
import { passwordChecks } from '@/lib/passwordRules';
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
  const [show, setShow] = useState(false);
  const updatePassword = useReverification(
    (args: { newPassword: string; currentPassword?: string; signOutOfOtherSessions: boolean }) => user!.updatePassword(args),
    { onNeedsReverification: reverify.onNeedsReverification },
  );
  if (!user) return <Screen edges={['bottom']}><View /></Screen>;
  const hasPassword = user.passwordEnabled;
  const email = user.primaryEmailAddress?.emailAddress;

  const save = async () => {
    setError(null);
    if (next.length < 8) return setError('Use at least 8 characters.');
    if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) return setError('Use letters and numbers.');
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

  const checks = passwordChecks(next, again);
  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', gap: 6, paddingVertical: 8 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: c.violetSurface }}>
            <Ionicons name="key-outline" size={32} color={c.violet} />
          </View>
          <Text variant="h2" style={{ marginTop: 6 }}>{hasPassword ? 'Change your password' : 'Create a password'}</Text>
          <Text variant="bodySmall" muted style={{ textAlign: 'center' }}>
            {email ? `For ${maskEmail(email)}` : 'Sign in with your email and this password (needed for the staff portals).'}
          </Text>
        </View>
        {hasPassword && <Input label="Current password" secureTextEntry={!show} autoComplete="current-password" value={current} onChangeText={setCurrent} />}
        <Input label="New password" secureTextEntry={!show} autoComplete="new-password" value={next} onChangeText={setNext} />
        <Input label="New password again" secureTextEntry={!show} autoComplete="new-password" value={again} onChangeText={setAgain} />
        <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="switch" accessibilityState={{ checked: show }} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
          <Row gap={6}>
            <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={16} color={c.primary} />
            <Text variant="caption" color={c.primary} style={{ fontWeight: '600' }}>{show ? 'Hide passwords' : 'Show passwords'}</Text>
          </Row>
        </Pressable>
        <Row gap={14} style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
          {checks.map((r) => (
            <Row key={r.label} gap={4}>
              <Ionicons name={r.ok ? 'checkmark-circle' : 'ellipse-outline'} size={15} color={r.ok ? c.success : c.textFaint} />
              <Text variant="caption" color={r.ok ? c.success : undefined} muted={!r.ok}>{r.label}</Text>
            </Row>
          ))}
        </Row>
        {error && <Text variant="caption" color={c.danger} accessibilityRole="alert">{error}</Text>}
        <View style={{ flex: 1 }} />
        <Text variant="caption" muted style={{ textAlign: 'center' }}>Saving signs you out on other devices. If we ask you to confirm it’s you, we send a code to your email or phone.</Text>
        <Button title={hasPassword ? 'Change password' : 'Save password'} onPress={() => void save()} loading={saving}
          disabled={!checks.every((r) => r.ok) || (hasPassword && !current)} />
      </ScrollView>
      {reverify.sheet}
    </Screen>
  );
}
