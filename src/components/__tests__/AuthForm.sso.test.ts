jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn(), warmUpAsync: jest.fn(), coolDownAsync: jest.fn() }));
jest.mock('expo-auth-session', () => ({}));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));
jest.mock('@/lib/sentry', () => ({ Sentry: { addBreadcrumb: jest.fn(), captureMessage: jest.fn() } }));

import { ClerkAPIResponseError } from '@clerk/shared/error';

import { clerkErrorMessage } from '../AuthForm';

// Android Google sign-in investigation, 2 Jan 2027 (owner-reported: blank screen, then "Sign-in
// didn't finish"): confirms the one piece of this flow's error handling that's actually testable
// without a live OAuth browser session -- that a genuine network failure or timeout produces
// clear, specific copy instead of falling through to something vague.
function clerkError(code: string) {
  return new ClerkAPIResponseError(code, { data: [{ code, message: code, long_message: code }], status: 422 });
}

describe('clerkErrorMessage (SSO/network failure copy)', () => {
  it('gives a clear message for a lost connection', () => {
    expect(clerkErrorMessage(new Error('Network request failed'))).toBe('No internet connection. Check your connection and try again.');
    expect(clerkErrorMessage(new Error('failed to fetch'))).toBe('No internet connection. Check your connection and try again.');
  });

  it('gives a clear message for a timeout', () => {
    expect(clerkErrorMessage(new Error('Request timed out'))).toBe('That took too long. Please try again.');
  });

  it('surfaces a real Clerk API error message untouched', () => {
    expect(clerkErrorMessage(clerkError('oauth_access_denied'))).toBe('oauth_access_denied');
  });

  it('falls back to the raw error message for anything else', () => {
    expect(clerkErrorMessage(new Error('something unexpected'))).toBe('something unexpected');
  });
});
