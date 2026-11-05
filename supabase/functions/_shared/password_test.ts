import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';

import { temporaryPassword } from './password.ts';

Deno.test('temporary passwords are long, mixed and not repeated', () => {
  const a = temporaryPassword();
  const b = temporaryPassword();
  assertEquals(a.length, 16);
  assertNotEquals(a, b);
  for (let i = 0; i < 200; i++) {
    const p = temporaryPassword();
    assert(/[A-Z]/.test(p) && /[a-z]/.test(p) && /[2-9]/.test(p) && /[!@#$%*?]/.test(p), p);
    assert(!/[0O1lI]/.test(p), p);
  }
});
