import { fireEvent, render, screen } from '@testing-library/react-native';

import PhoneScreen from '../account/phone';

const createPhoneNumber = jest.fn(async (args: { phoneNumber: string }) => ({
  id: 'pn_1',
  phoneNumber: args.phoneNumber,
  prepareVerification: jest.fn(async () => {}),
}));
const mockUser = { phoneNumbers: [] as { id: string; verification?: { status: string } }[], createPhoneNumber, reload: jest.fn() };

jest.mock('@clerk/clerk-expo', () => ({
  useUser: () => ({ user: mockUser }),
  // The real hook wraps `fn`, retrying after step-up auth; identity passthrough is enough here.
  useReverification: (fn: unknown) => fn,
}));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), replace: jest.fn(), push: jest.fn() } }));
jest.mock('@/components/ReverifySheet', () => ({ useReverifySheet: () => ({ sheet: null, onNeedsReverification: jest.fn() }) }));

beforeEach(() => {
  jest.clearAllMocks();
  mockUser.phoneNumbers = [];
});

it('normalizes a Pakistani number typed without a country code before sending it to Clerk', async () => {
  await render(<PhoneScreen />);
  await fireEvent.changeText(screen.getByPlaceholderText('+92 300 1234567'), '0300 1234567');
  await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

  expect(createPhoneNumber).toHaveBeenCalledWith({ phoneNumber: '+923001234567' });
});

it('also normalizes a number typed with the country code repeated', async () => {
  await render(<PhoneScreen />);
  await fireEvent.changeText(screen.getByPlaceholderText('+92 300 1234567'), '92 0300 1234567');
  await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

  expect(createPhoneNumber).toHaveBeenCalledWith({ phoneNumber: '+923001234567' });
});
