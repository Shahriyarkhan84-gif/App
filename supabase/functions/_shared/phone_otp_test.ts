import { assert, assertEquals } from 'jsr:@std/assert@1';

import { checkOutcome, isE164, phoneUsername, sendOutcome, vonageNumber } from './phone_otp.ts';

Deno.test('accepts E.164 numbers only', () => {
  assert(isE164('+923001234567'));
  assert(isE164('+14155552671'));
  for (const bad of ['923001234567', '+0300123456', '+92', '03001234567', '+92 300 1234567', 12, null]) assert(!isE164(bad));
});

Deno.test('strips the leading + for Vonage', () => {
  assertEquals(vonageNumber('+923001234567'), '923001234567');
});

Deno.test('signs in only on Vonage status 0', () => {
  assertEquals(checkOutcome({ status: '0' }), 'approved');
  assertEquals(checkOutcome({ status: '16' }), 'wrong_code');
  assertEquals(checkOutcome({ status: '17' }), 'too_many_tries');
  assertEquals(checkOutcome({ status: '101' }), 'code_expired');
  assertEquals(checkOutcome(null), 'code_expired');
});

Deno.test('a send is sent, already in flight, or failed', () => {
  assertEquals(sendOutcome({ status: '0' }), 'sent');
  assertEquals(sendOutcome({ status: '10' }), 'in_progress');
  assertEquals(sendOutcome({ status: '15' }), 'failed');
  assertEquals(sendOutcome(null), 'failed');
});

Deno.test('new-account usernames are zl + 9 digits', () => {
  assertEquals(phoneUsername(() => 0.5), 'zl555555555');
  assert(/^zl\d{9}$/.test(phoneUsername()));
});
