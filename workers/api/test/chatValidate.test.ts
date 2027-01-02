import { describe, expect, it } from 'vitest';

import { ApiError } from '../src/errors';
import { dmThreadName, isBlockedPair, MAX_MESSAGE_BYTES, messageBody, safeId } from '../src/chatValidate';

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as ApiError).code; } return 'no_error'; };

describe('messageBody', () => {
  it('trims and accepts 1-300 chars', () => {
    expect(messageBody('  hi  ')).toBe('hi');
    expect(messageBody('a'.repeat(MAX_MESSAGE_BYTES))).toBe('a'.repeat(MAX_MESSAGE_BYTES));
  });
  it('refuses empty, too long, and non-strings', () => {
    expect(code(() => messageBody(''))).toBe('invalid_body');
    expect(code(() => messageBody('   '))).toBe('invalid_body');
    expect(code(() => messageBody('a'.repeat(MAX_MESSAGE_BYTES + 1)))).toBe('invalid_body');
    expect(code(() => messageBody(123))).toBe('invalid_body');
    expect(code(() => messageBody(null))).toBe('invalid_body');
  });
});

describe('safeId', () => {
  it('accepts Clerk-shaped and plain ids', () => {
    expect(safeId('user_2abc123', 'user_id')).toBe('user_2abc123');
    expect(safeId('room-01', 'room_id')).toBe('room-01');
  });
  it('refuses path separators, empty, and oversized ids', () => {
    expect(code(() => safeId('../etc/passwd', 'room_id'))).toBe('invalid_room_id');
    expect(code(() => safeId('', 'user_id'))).toBe('invalid_user_id');
    expect(code(() => safeId('a'.repeat(65), 'user_id'))).toBe('invalid_user_id');
    expect(code(() => safeId('has space', 'room_id'))).toBe('invalid_room_id');
  });
});

describe('dmThreadName', () => {
  it('is order-independent, so both participants land on the same Durable Object', () => {
    expect(dmThreadName('user_a', 'user_b')).toBe(dmThreadName('user_b', 'user_a'));
  });
  it('refuses messaging yourself', () => {
    expect(code(() => dmThreadName('user_a', 'user_a'))).toBe('not_yourself');
  });
});

describe('isBlockedPair', () => {
  const rows = [{ blocker_id: 'user_a', blocked_id: 'user_b' }];
  it('catches a block in either direction', () => {
    expect(isBlockedPair(rows, 'user_a', 'user_b')).toBe(true);
    expect(isBlockedPair(rows, 'user_b', 'user_a')).toBe(true);
  });
  it('is false for an unrelated pair', () => {
    expect(isBlockedPair(rows, 'user_a', 'user_c')).toBe(false);
  });
});
