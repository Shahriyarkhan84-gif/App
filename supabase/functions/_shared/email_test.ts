import { assertEquals } from 'jsr:@std/assert@1';

import { resendFromClerkEmail } from './email.ts';

const base = { to_email_address: 'a@b.com', subject: '123456 is your code', body: '<p>123456</p>', body_plain: '123456', data: { otp_code: '123456' } };

Deno.test('sends Clerk code emails that Clerk does not deliver itself', () => {
  assertEquals(resendFromClerkEmail({ ...base, delivered_by_clerk: false }), { to: 'a@b.com', subject: '123456 is your code', html: '<p>123456</p>', text: '123456' });
});

Deno.test('skips emails Clerk delivers, so nobody gets the code twice', () => {
  assertEquals(resendFromClerkEmail({ ...base, delivered_by_clerk: true }), null);
  assertEquals(resendFromClerkEmail(base), null);
});

Deno.test('skips incomplete emails', () => {
  assertEquals(resendFromClerkEmail({ ...base, to_email_address: undefined, delivered_by_clerk: false }), null);
  assertEquals(resendFromClerkEmail(null), null);
});

Deno.test('wraps a plain-text-only email safely', () => {
  const m = resendFromClerkEmail({ to_email_address: 'a@b.com', subject: 'Code', body_plain: '<b>1</b>', delivered_by_clerk: false, data: { otp_code: '1' } });
  assertEquals(m?.html, '<pre style="font-family:inherit;white-space:pre-wrap">&lt;b&gt;1&lt;/b&gt;</pre>');
});

Deno.test('sends only one-time codes, never other Clerk emails', () => {
  assertEquals(resendFromClerkEmail({ ...base, data: {}, delivered_by_clerk: false }), null);
  assertEquals(resendFromClerkEmail({ ...base, data: null, delivered_by_clerk: false }), null);
});
