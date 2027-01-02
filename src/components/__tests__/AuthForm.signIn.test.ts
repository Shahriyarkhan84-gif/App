// AuthForm.tsx runs WebBrowser.maybeCompleteAuthSession() and other native side effects at module
// load (fine in the app, but they hang under Jest's node environment) -- mock them out so this
// file can test the pure signInErrorMessage / isUnknownIdentifierError / isAlreadySignedInError
// helpers without pulling in a real OAuth browser session.
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn(), warmUpAsync: jest.fn(), coolDownAsync: jest.fn() }));
jest.mock('expo-auth-session', () => ({}));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));

import { ClerkAPIResponseError } from '@clerk/shared/error';

import { signInErrorMessage, isUnknownIdentifierError, isAlreadySignedInError } from '../AuthForm';

// Stage 4 (Test) of the owner's 5-stage pass, 2027: sign-in success/failure coverage for the
// account-enumeration fix (task #15). isClerkAPIResponseError() does an instanceof check, so a
// real ClerkAPIResponseError is built instead of a plain object shaped like one.
function clerkError(code: string) {
  return new ClerkAPIResponseError(code, { data: [{ code, message: code, long_message: code }], status: 422 });
}

describe('signInErrorMessage (enumeration-safe sign-in)', () => {
  it('gives the same generic message for an unknown account as for a wrong password', () => {
    const unknownAccount = signInErrorMessage(clerkError('form_identifier_not_found'));
    const wrongPassword = signInErrorMessage(clerkError('form_password_incorrect'));
    expect(unknownAccount).toBe(wrongPassword);
    expect(unknownAccount).toBe('That email or password is not right.');
  });

  it('does not leak which specific Clerk error code occurred for either case', () => {
    const msg = signInErrorMessage(clerkError('form_identifier_not_found'));
    expect(msg).not.toMatch(/identifier_not_found|password_incorrect/i);
  });

  it('passes through other Clerk errors (e.g. rate limiting) with their own message', () => {
    const msg = signInErrorMessage(clerkError('too_many_requests'));
    expect(msg).toBe('too_many_requests');
  });
});

describe('isUnknownIdentifierError / isAlreadySignedInError', () => {
  it('flags an unknown identifier so password-reset / sign-up flows can treat it as success', () => {
    expect(isUnknownIdentifierError(clerkError('form_identifier_not_found'))).toBe(true);
    expect(isUnknownIdentifierError(clerkError('form_password_incorrect'))).toBe(false);
  });

  it('flags an already-active session as not-a-failure', () => {
    expect(isAlreadySignedInError(clerkError('session_exists'))).toBe(true);
    expect(isAlreadySignedInError(clerkError('form_identifier_not_found'))).toBe(false);
  });

  it('treats a non-Clerk error as neither', () => {
    const err = new Error('network request failed');
    expect(isUnknownIdentifierError(err)).toBe(false);
    expect(isAlreadySignedInError(err)).toBe(false);
  });
});
