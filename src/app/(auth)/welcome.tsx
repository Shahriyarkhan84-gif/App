import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Signed-out start. The login page now has the big Google / Apple buttons above "Welcome back"
 * (owner, 20 Nov 2026: "merge it before welcome back"), so /welcome just opens it, passing on any
 * notice (e.g. a Google or Apple sign-in that never finished, from sso-callback).
 */
export default function WelcomeScreen() {
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  return <Redirect href={{ pathname: '/sign-in', params: notice ? { notice } : {} }} />;
}
