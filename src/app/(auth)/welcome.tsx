import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Signed-out start. Since the D4 sign-in design (owner, 20 Nov 2026) the login page itself has the
 * email form and Google / Apple, so /welcome just opens it, passing on any notice (e.g. a Google or
 * Apple sign-in that never finished, from sso-callback).
 */
export default function WelcomeScreen() {
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  return <Redirect href={{ pathname: '/sign-in', params: notice ? { notice } : {} }} />;
}
