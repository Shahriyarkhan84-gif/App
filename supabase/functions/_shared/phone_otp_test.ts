import { assert, assertEquals } from 'jsr:@std/assert@1';

import { checkOutcome, isE164, phoneUsername, sendPlan, sendResult } from './phone_otp.ts';

Deno.test('accepts E.164 numbers only', () => {
  assert(isE164('+923001234567'));
  assert(isE164('+14155552671'));
  for (const bad of ['923001234567', '+0300123456', '+92', '03001234567', '+92 300 1234567', 12, null]) assert(!isE164(bad));
});

Deno.test('signs in only on Approved for the same number', () => {
  assertEquals(checkOutcome({ status: 'Approved', phone: { full_number: '+923001234567' } }, '+923001234567'), 'approved');
  assertEquals(checkOutcome({ status: 'Approved', phone: { full_number: '+923009999999' } }, '+923001234567'), 'code_expired');
  assertEquals(checkOutcome({ status: 'Approved', phone: null }, '+923001234567'), 'code_expired');
});

Deno.test('maps the other Didit answers', () => {
  assertEquals(checkOutcome({ status: 'Failed', phone: null }, '+923001234567'), 'wrong_code');
  assertEquals(checkOutcome({ status: 'Declined' }, '+923001234567'), 'code_declined');
  assertEquals(checkOutcome({ status: 'Expired or Not Found' }, '+923001234567'), 'code_expired');
  assertEquals(checkOutcome(null, '+923001234567'), 'code_expired');
});

Deno.test('new-account usernames are zl + 9 digits', () => {
  assertEquals(phoneUsername(() => 0.5), 'zl555555555');
  assert(/^zl\d{9}$/.test(phoneUsername()));
});

Deno.test('WhatsApp first, SMS as the fallback; SMS only when asked', () => {
  assertEquals(sendPlan(undefined), ['whatsapp', 'sms']);
  assertEquals(sendPlan('whatsapp'), ['whatsapp', 'sms']);
  assertEquals(sendPlan('sms'), ['sms']);
  assertEquals(sendPlan('voice'), ['whatsapp', 'sms']);
});

Deno.test('send answers: sent, blocked, or try the next channel', () => {
  assertEquals(sendResult({ status: 'Success' }), 'sent');
  assertEquals(sendResult({ status: 'Blocked' }), 'blocked');
  assertEquals(sendResult({ status: 'Retry' }), 'try_next');
  assertEquals(sendResult(null), 'try_next');
});
