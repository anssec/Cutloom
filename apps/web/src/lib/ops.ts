import { NextResponse } from 'next/server';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';

export interface OpsResult {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
}

export function opsConfig(): { url: string; token: string } | null {
  const url = process.env.OPS_URL;
  const token = process.env.OPS_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export async function callOps(path: string, init: { method?: string; body?: unknown } = {}): Promise<OpsResult> {
  const config = opsConfig();
  if (!config) return { ok: false, status: 503, body: { error: 'ops_not_configured' } };
  try {
    const response = await fetch(`${config.url}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${config.token}`,
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    let body: Record<string, unknown>;
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      body = { error: 'invalid_ops_response' };
    }
    return { ok: response.ok, status: response.status, body };
  } catch {
    return { ok: false, status: 503, body: { error: 'ops_unavailable' } };
  }
}

export function opsResponse(result: OpsResult): Response {
  return NextResponse.json(result.body, { status: result.status });
}

export function requireOwner(request: Request): Response | null {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  return null;
}
