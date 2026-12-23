import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'vw_session';
export const DEFAULT_SESSION_TTL_SEC = 7 * 24 * 60 * 60;

export interface SessionPayload {
  sub: 'owner';
  exp: number;
}

export function createSessionToken(
  secret: string,
  nowMs: number = Date.now(),
  ttlSec: number = DEFAULT_SESSION_TTL_SEC,
): string {
  const payload: SessionPayload = {
    sub: 'owner',
    exp: Math.floor(nowMs / 1000) + ttlSec,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(
  secret: string,
  token: string,
  nowMs: number = Date.now(),
): SessionPayload | null {
  if (!secret || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;
  const expected = createHmac('sha256', secret).update(encoded).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (parsed.sub !== 'owner' || typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp)) return null;
    if (parsed.exp * 1000 <= nowMs) return null;
    return { sub: 'owner', exp: parsed.exp };
  } catch {
    return null;
  }
}
