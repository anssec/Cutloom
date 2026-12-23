import { NextResponse } from 'next/server';
import {
  createSessionToken,
  DEFAULT_SESSION_TTL_SEC,
  SESSION_COOKIE,
  verifyPassword,
} from '@video-workflow/core/auth';

export const runtime = 'nodejs';

const WINDOW_MS = 60_000;
const MAX_FAILURES = 5;
// Single-owner app: one global bucket. Client-supplied headers (X-Forwarded-For)
// must not be trusted, since Compose exposes the web process directly.
let failures: number[] = [];

export function resetLoginRateLimitForTests(): void {
  failures = [];
}

function recentFailures(now: number): number[] {
  failures = failures.filter((at) => now - at < WINDOW_MS);
  return failures;
}

export async function POST(request: Request): Promise<Response> {
  const passwordHash = process.env.APP_PASSWORD_HASH;
  const secret = process.env.SESSION_SECRET;
  if (!passwordHash || !secret) {
    return NextResponse.json({ error: 'server_not_configured' }, { status: 500 });
  }
  const now = Date.now();
  const recent = recentFailures(now);
  if (recent.length >= MAX_FAILURES) {
    return NextResponse.json({ error: 'too_many_attempts' }, { status: 429 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  const password =
    typeof body === 'object' && body !== null && typeof (body as { password?: unknown }).password === 'string'
      ? (body as { password: string }).password
      : '';
  if (!verifyPassword(password, passwordHash)) {
    recent.push(now);
    return NextResponse.json({ error: 'invalid_password' }, { status: 401 });
  }
  failures = [];
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, createSessionToken(secret), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: DEFAULT_SESSION_TTL_SEC,
    secure: process.env.COOKIE_SECURE === 'true',
  });
  return response;
}
