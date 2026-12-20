import { describe, expect, it } from 'vitest';

import { bearer } from '../src/auth';
import { ApiError } from '../src/errors';
import { verifySvix } from '../src/svix';
import { animationSlug, MAX_IMAGE_BYTES, profilePatch, uploadKey } from '../src/validate';

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as ApiError).code; } return 'no_error'; };

describe('profilePatch', () => {
  it('accepts allowed fields and trims names', () => {
    expect(profilePatch({ display_name: '  Ayesha ', language: 'ur', hide_location: true, interests: ['music'] }))
      .toEqual({ display_name: 'Ayesha', language: 'ur', hide_location: true, interests: ['music'] });
  });
  it('refuses role, status, numbers and anything unknown', () => {
    for (const k of ['role', 'status', 'user_number', 'verified_at', 'is_official', 'id']) expect(code(() => profilePatch({ [k]: 'x' }))).toBe('field_not_allowed');
  });
  it('refuses bad values', () => {
    expect(code(() => profilePatch({ display_name: '' }))).toBe('invalid_display_name');
    expect(code(() => profilePatch({ bio: 'x'.repeat(301) }))).toBe('invalid_bio');
    expect(code(() => profilePatch({ who_can_message: 'anyone' }))).toBe('invalid_who_can_message');
    expect(code(() => profilePatch({ interests: new Array(11).fill('a') }))).toBe('invalid_interests');
    expect(code(() => profilePatch({}))).toBe('invalid_request');
    expect(code(() => profilePatch([]))).toBe('invalid_request');
  });
});

describe('uploadKey', () => {
  it('puts files in the user folder with the right extension', () => {
    expect(uploadKey('avatars', 'user_2abc', 'image/png', 10, 'id1')).toBe('avatars/user_2abc/id1.png');
  });
  it('refuses wrong types, empty and oversized files, and odd user ids', () => {
    expect(code(() => uploadKey('avatars', 'u1', 'image/gif', 10, 'x'))).toBe('unsupported_type');
    expect(code(() => uploadKey('avatars', 'u1', 'image/jpeg', 0, 'x'))).toBe('empty_file');
    expect(code(() => uploadKey('avatars', 'u1', 'image/jpeg', MAX_IMAGE_BYTES + 1, 'x'))).toBe('file_too_large');
    expect(code(() => uploadKey('avatars', '../etc', 'image/jpeg', 10, 'x'))).toBe('invalid_user');
  });
});

describe('animationSlug', () => {
  it('accepts a lowercase slug', () => {
    expect(animationSlug('gift', 'category')).toBe('gift');
    expect(animationSlug('g01', 'id')).toBe('g01');
  });
  it('refuses anything that is not a plain lowercase slug', () => {
    expect(code(() => animationSlug('../secrets', 'category'))).toBe('invalid_category');
    expect(code(() => animationSlug('Gift', 'category'))).toBe('invalid_category');
    expect(code(() => animationSlug('gift/g01', 'id'))).toBe('invalid_id');
    expect(code(() => animationSlug('', 'id'))).toBe('invalid_id');
    expect(code(() => animationSlug('a'.repeat(41), 'id'))).toBe('invalid_id');
  });
});

describe('bearer', () => {
  it('reads only a well-formed bearer token', () => {
    expect(bearer('Bearer abc.def')).toBe('abc.def');
    expect(bearer('bearer abc')).toBe('abc');
    expect(bearer('Basic abc')).toBeNull();
    expect(bearer(undefined)).toBeNull();
  });
});

describe('verifySvix', () => {
  const secret = 'whsec_' + btoa('test-secret-key-0123456789');
  async function sign(id: string, ts: string, body: string) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-key-0123456789'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
    return 'v1,' + btoa(String.fromCharCode(...mac));
  }
  it('accepts a correct signature and rejects tampering or old timestamps', async () => {
    const now = 1_800_000_000, ts = String(now), body = '{"type":"user.created"}';
    const sig = await sign('msg_1', ts, body);
    expect(await verifySvix(secret, 'msg_1', ts, `v1,bad ${sig}`, body, now)).toBe(true);
    expect(await verifySvix(secret, 'msg_1', ts, sig, body + ' ', now)).toBe(false);
    expect(await verifySvix(secret, 'msg_1', ts, sig, body, now + 301)).toBe(false);
    expect(await verifySvix(secret, null, ts, sig, body, now)).toBe(false);
  });
});
