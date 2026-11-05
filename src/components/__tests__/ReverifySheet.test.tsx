import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ReverifySheet } from '../ReverifySheet';

// Each render hands out a NEW session object, as Clerk does after startVerification: the code must still arrive.
let mockRenders = 0;
const mockAttempt = jest.fn(async () => ({ status: 'complete' }));
const mockSession = () => ({
  id: `s${++mockRenders}`,
  startVerification: async () => ({ supportedFirstFactors: [{ strategy: 'email_code', emailAddressId: 'e1', safeIdentifier: 'k••••8@gmail.com' }] }),
  prepareFirstFactorVerification: async () => ({}),
  attemptFirstFactorVerification: mockAttempt,
});
jest.mock('@clerk/clerk-expo', () => ({
  useSession: () => ({ session: mockSession() }),
  useUser: () => ({ user: { primaryEmailAddress: { emailAddress: 'khan8@gmail.com' } } }),
}));

it('shows the code boxes at once and lets you confirm once the code is sent', async () => {
  jest.useFakeTimers();
  const complete = jest.fn();
  const request = { complete, cancel: jest.fn(), level: 'first_factor' as const };
  await render(<ReverifySheet request={request} onDone={() => {}} />);
  // The 6 boxes are there before the code has gone out.
  expect(screen.getByLabelText('Verification code, 6 digits')).toBeTruthy();
  await act(async () => { jest.runAllTimers(); });
  await act(async () => { await Promise.resolve(); });
  expect(await screen.findByText(/we sent to k••••8@gmail.com/)).toBeTruthy();
  expect(screen.queryByText('Sending the code…')).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Verification code, 6 digits'), '123456');
  await act(async () => { jest.runAllTimers(); });
  expect(mockAttempt).toHaveBeenCalledWith({ strategy: 'email_code', code: '123456' });
  expect(complete).toHaveBeenCalled();
  jest.useRealTimers();
});
