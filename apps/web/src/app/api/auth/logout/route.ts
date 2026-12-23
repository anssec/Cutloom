import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@video-workflow/core/auth';

export const runtime = 'nodejs';

export async function POST(): Promise<Response> {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    secure: process.env.COOKIE_SECURE === 'true',
  });
  return response;
}
