import { NextResponse } from 'next/server';
import { callOps, opsResponse, requireOwner } from '@/lib/ops';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  return opsResponse(await callOps('/env'));
}

export async function POST(request: Request): Promise<Response> {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  const changes = (body as { changes?: unknown } | null)?.changes;
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  for (const value of Object.values(changes)) {
    if (typeof value !== 'string') return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  return opsResponse(await callOps('/env', { method: 'POST', body: { changes } }));
}
