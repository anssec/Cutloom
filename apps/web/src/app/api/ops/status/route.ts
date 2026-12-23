import { callOps, opsResponse, requireOwner } from '@/lib/ops';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  return opsResponse(await callOps('/status'));
}
