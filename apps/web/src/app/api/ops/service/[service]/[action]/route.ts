import { NextResponse } from 'next/server';
import { callOps, opsResponse, requireOwner } from '@/lib/ops';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  ctx: { params: Promise<{ service: string; action: string }> },
): Promise<Response> {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  const { service, action } = await ctx.params;
  if (service !== 'web' && service !== 'worker') {
    return NextResponse.json({ error: 'invalid_service' }, { status: 400 });
  }
  if (action !== 'restart' && action !== 'stop' && action !== 'start') {
    return NextResponse.json({ error: 'invalid_action' }, { status: 400 });
  }
  if (service === 'web' && action !== 'restart') {
    return NextResponse.json({ error: 'web_control_restricted' }, { status: 400 });
  }
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const delayRaw = (body as { delayMs?: unknown } | null)?.delayMs;
  const delayMs = typeof delayRaw === 'number' && Number.isInteger(delayRaw) ? Math.min(10000, Math.max(0, delayRaw)) : 0;
  return opsResponse(await callOps(`/containers/${service}/${action}`, { method: 'POST', body: { delayMs } }));
}
