import { inviteLink, parseInviteCode } from '../referral';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));
jest.mock('../profile', () => ({ useProfile: () => ({ profile: null }) }));
jest.mock('../supabase', () => ({ useSupabase: () => ({}) }));

describe('referral codes', () => {
  it('reads an ID from an invite link', () => {
    expect(parseInviteCode('98317171')).toBe(98317171);
    expect(parseInviteCode(' 98317171 ')).toBe(98317171);
    expect(parseInviteCode('abc')).toBeNull();
    expect(parseInviteCode(undefined)).toBeNull();
  });
  it('builds the invite link from the ID', () => {
    expect(inviteLink(98317171)).toMatch(/\/i\/98317171$/);
  });
});
