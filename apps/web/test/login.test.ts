import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '@video-workflow/core/auth';
import { createSessionToken, SESSION_COOKIE, verifySessionToken } from '@video-workflow/core/auth';
import { POST as login } from '../src/app/api/auth/login/route';
import { getOwnerFromRequest } from '../src/lib/auth';

beforeAll(() => {
  process.env.APP_PASSWORD_HASH = hashPassword('test-password');
  process.env.SESSION_SECRET = 's'.repeat(32);
});

import { resetLoginRateLimitForTests } from '../src/app/api/auth/login/route';

beforeEach(() => {
  resetLoginRateLimitForTests();
});

let counter = 0;
const request = (body: unknown, ip = `10.0.0.${++counter}`) =>
  new Request('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });

describe('login route', () => {
  it('rejects a wrong password with 401', async () => {
    const res = await login(request({ password: 'wrong-password' }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'invalid_password' });
  });

  it('accepts the right password and sets the session cookie', async () => {
    const res = await login(request({ password: 'test-password' }));
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${SESSION_COOKIE}=`);
    expect(cookie.toLowerCase()).toContain('httponly');
    const token = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
    expect(verifySessionToken(process.env.SESSION_SECRET!, decodeURIComponent(token!))?.sub).toBe('owner');
  });

  it('returns 500 when auth env is missing', async () => {
    const saved = process.env.APP_PASSWORD_HASH;
    delete process.env.APP_PASSWORD_HASH;
    try {
      const res = await login(request({ password: 'test-password' }));
      expect(res.status).toBe(500);
    } finally {
      process.env.APP_PASSWORD_HASH = saved;
    }
  });

  it('rate limits repeated failures and cannot be bypassed with a spoofed X-Forwarded-For', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await login(request({ password: 'wrong-password' }, `10.9.9.${i}`));
      expect(res.status).toBe(401);
    }
    const blocked = await login(request({ password: 'test-password' }, '10.9.9.99'));
    expect(blocked.status).toBe(429);
  });
});

describe('getOwnerFromRequest', () => {
  it('reads and verifies the session cookie', () => {
    const token = createSessionToken(process.env.SESSION_SECRET!);
    const ok = new Request('http://localhost/', { headers: { cookie: `other=1; ${SESSION_COOKIE}=${token}` } });
    expect(getOwnerFromRequest(ok)?.sub).toBe('owner');
    expect(getOwnerFromRequest(new Request('http://localhost/'))).toBeNull();
    expect(
      getOwnerFromRequest(new Request('http://localhost/', { headers: { cookie: `${SESSION_COOKIE}=bad` } })),
    ).toBeNull();
  });
});
