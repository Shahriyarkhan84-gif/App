import { Redirect } from 'expo-router';

/**
 * The email sign-up page was removed (owner, 9 Dec 2026). New people join from the welcome page with
 * Google, Apple or phone; this route only sends old links and bookmarks there.
 */
export default function SignUpRemoved() {
  return <Redirect href="/welcome" />;
}
