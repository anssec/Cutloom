import { NextResponse } from 'next/server';
import { callOps, opsResponse, requireOwner } from '@/lib/ops';
import { withApiErrors } from '@/lib/api';

export const runtime = 'nodejs';

export const GET = withApiErrors(async (request: Request): Promise<Response> => {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  const url = new URL(request.url);
  const service = url.searchParams.get('service');
  if (service !== 'web' && service !== 'worker') {
    return NextResponse.json({ error: 'invalid_service' }, { status: 400 });
  }
  const tail = Number(url.searchParams.get('tail') ?? 200);
  const safeTail = Number.isInteger(tail) ? Math.min(2000, Math.max(1, tail)) : 200;
  return opsResponse(await callOps(`/logs?service=${service}&tail=${safeTail}`));
});
