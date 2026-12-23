import { callOps, opsResponse, requireOwner } from '@/lib/ops';
import { withApiErrors } from '@/lib/api';

export const runtime = 'nodejs';

export const GET = withApiErrors(async (request: Request): Promise<Response> => {
  const unauthorized = requireOwner(request);
  if (unauthorized) return unauthorized;
  return opsResponse(await callOps('/status'));
});
