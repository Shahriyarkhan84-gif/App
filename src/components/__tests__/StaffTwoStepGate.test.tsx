import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { StaffTwoStepGate } from '../StaffTwoStepGate';

// Owner's bug list follow-up, 28 Dec 2026: the gate used to check only Clerk's useUser(), so a
// Supabase-Auth staff account (no Clerk user at all) skipped the gate entirely and rendered the
// portal straight through -- with no way to ever call staff_totp_verify() and pass two-step.
const mockUseStaffAuthSession = jest.fn();
jest.mock('@/lib/staffAuth', () => ({ useStaffAuthSession: () => mockUseStaffAuthSession() }));
jest.mock('@/lib/supabase', () => ({ useSupabase: () => ({}) }));

const mockStatus = jest.fn();
jest.mock('@/lib/twoStep', () => ({ twoStep: { verify: jest.fn() }, useTwoStepStatus: (enabled: boolean) => mockStatus(enabled) }));

let mockClerkUser: { passwordEnabled: boolean } | null = null;
jest.mock('@clerk/clerk-expo', () => ({ useUser: () => ({ user: mockClerkUser, isLoaded: true }) }));

beforeEach(() => {
  jest.clearAllMocks();
  mockClerkUser = null;
});

it('shows the code screen for a Supabase-Auth session even with no Clerk user', async () => {
  mockUseStaffAuthSession.mockReturnValue({ session: { access_token: 'sb_tok' }, isLoaded: true });
  mockStatus.mockReturnValue({ data: { enabled: true, verified: false }, error: null, reload: jest.fn() });

  await render(
    <StaffTwoStepGate portal="admin console">
      <Text>Secret console content</Text>
    </StaffTwoStepGate>,
  );

  expect(await screen.findByText('Enter your code')).toBeTruthy();
  expect(screen.queryByText('Secret console content')).toBeNull();
});

it('renders children straight through when nobody is signed in to either system', async () => {
  mockUseStaffAuthSession.mockReturnValue({ session: null, isLoaded: true });

  await render(
    <StaffTwoStepGate portal="admin console">
      <Text>Secret console content</Text>
    </StaffTwoStepGate>,
  );

  expect(await screen.findByText('Secret console content')).toBeTruthy();
});
