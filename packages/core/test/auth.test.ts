import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password';
import { createSessionToken, verifySessionToken } from '../src/auth/session';

it('hashes and verifies passwords', () => {
  const hash = hashPassword('correct horse battery');
  expect(hash.startsWith('scrypt:')).toBe(true);
  expect(verifyPassword('correct horse battery', hash)).toBe(true);
  expect(verifyPassword('wrong', hash)).toBe(false);
  expect(verifyPassword('correct horse battery', 'garbage')).toBe(false);
  expect(hashPassword('correct horse battery')).not.toBe(hash);
});
it('signs, rejects tamper and expiry', () => {
  const token = createSessionToken('x'.repeat(32), 1_000_000, 60);
  expect(verifySessionToken('x'.repeat(32), token, 1_030_000)?.sub).toBe('owner');
  expect(verifySessionToken('x'.repeat(32), token, 1_061_000)).toBeNull();
  expect(verifySessionToken('y'.repeat(32), token, 1_030_000)).toBeNull();
  expect(verifySessionToken('x'.repeat(32), token + 'x', 1_030_000)).toBeNull();
  expect(verifySessionToken('x'.repeat(32), 'not-a-token', 1_030_000)).toBeNull();
});
