import { describe, expect, it } from 'vitest';

import { ApiError } from '../src/errors';
import { isE164, phoneUsername } from '../src/phone';

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as ApiError).code; } return 'no_error'; };

describe('isE164', () => {
  it('accepts a well-formed E.164 number', () => {
    expect(isE164('+923001234567')).toBe('+923001234567');
    expect(isE164('+14155551234')).toBe('+14155551234');
  });
  it('refuses anything else', () => {
    for (const bad of ['923001234567', '+0123456789', '+1', '+1234567890123456', 'abc', '', null, undefined, 12345]) {
      expect(code(() => isE164(bad))).toBe('invalid_phone');
    }
  });
});

describe('phoneUsername', () => {
  it('generates a user_-prefixed placeholder that differs each time', () => {
    const a = phoneUsername(), b = phoneUsername();
    expect(a).toMatch(/^user_[0-9a-f]{10}$/);
    expect(a).not.toBe(b);
  });
});
