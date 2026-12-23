import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  SESSION_COOKIE,
  verifySessionToken,
  type SessionPayload,
} from '@video-workflow/core/auth';

export function parseCookieHeader(header: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const piece of header.split(';')) {
    const index = piece.indexOf('=');
    if (index < 0) continue;
    const name = piece.slice(0, index).trim();
    const value = piece.slice(index + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(value);
    } catch {
      result[name] = value;
    }
  }
  return result;
}

export function getOwnerFromRequest(req: Request): SessionPayload | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  const token = parseCookieHeader(req.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return null;
  return verifySessionToken(secret, token);
}

export async function requireOwnerPage(): Promise<SessionPayload> {
  const secret = process.env.SESSION_SECRET;
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const payload = secret && token ? verifySessionToken(secret, token) : null;
  if (!payload) redirect('/login');
  return payload;
}

export function unauthorizedJson(): Response {
  return Response.json({ error: 'unauthorized' }, { status: 401 });
}
