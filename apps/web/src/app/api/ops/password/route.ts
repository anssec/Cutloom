import { NextResponse } from 'next/server';
import { hashPassword } from '@video-workflow/core/auth';
import { callOps, requireOwner } from '@/lib/ops';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<Response> {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  const password = (body as { password?: unknown } | null)?.password;
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    return NextResponse.json({ error: 'password_must_be_8_to_200_characters' }, { status: 400 });
  }
  const saved = await callOps('/env', {
    method: 'POST',
    body: { changes: { APP_PASSWORD_HASH: hashPassword(password) } },
  });
  if (!saved.ok) return NextResponse.json(saved.body, { status: saved.status });
  const restart = await callOps('/containers/web/restart', { method: 'POST', body: { delayMs: 800 } });
  if (!restart.ok) return NextResponse.json(restart.body, { status: restart.status });
  return NextResponse.json({ ok: true, restarting: true });
}
