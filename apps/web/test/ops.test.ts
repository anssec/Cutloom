import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { GET as statusGet } from '../src/app/api/ops/status/route';
import { POST as envPost } from '../src/app/api/ops/env/route';
import { POST as actionPost } from '../src/app/api/ops/service/[service]/[action]/route';

let cookie = '';
const originalFetch = global.fetch;

beforeEach(() => {
  process.env.SESSION_SECRET = 's'.repeat(32);
  process.env.OPS_URL = 'http://ops:4100';
  process.env.OPS_TOKEN = 't'.repeat(32);
  cookie = `${SESSION_COOKIE}=${createSessionToken(process.env.SESSION_SECRET)}`;
});

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('ops proxy routes', () => {
  it('requires auth', async () => {
    const res = await statusGet(new Request('http://localhost/api/ops/status'));
    expect(res.status).toBe(401);
  });

  it('proxies status with the bearer token', async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    global.fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') });
      return Response.json({ ok: true, services: {}, disk: null });
    }) as unknown as typeof fetch;
    const res = await statusGet(new Request('http://localhost/api/ops/status', { headers: { cookie } }));
    expect(res.status).toBe(200);
    expect(calls[0]).toEqual({ url: 'http://ops:4100/status', auth: `Bearer ${'t'.repeat(32)}` });
  });

  it('rejects stopping the web service and forwards worker restarts', async () => {
    const calls: string[] = [];
    global.fetch = vi.fn(async (url: any) => {
      calls.push(String(url));
      return Response.json({ ok: true });
    }) as unknown as typeof fetch;
    const stop = await actionPost(
      new Request('http://localhost/api/ops/service/web/stop', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: '{}',
      }),
      { params: Promise.resolve({ service: 'web', action: 'stop' }) },
    );
    expect(stop.status).toBe(400);
    expect(calls).toHaveLength(0);
    const restart = await actionPost(
      new Request('http://localhost/api/ops/service/web/restart', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ delayMs: 500 }),
      }),
      { params: Promise.resolve({ service: 'web', action: 'restart' }) },
    );
    expect(restart.status).toBe(200);
    expect(calls[0]).toBe('http://ops:4100/containers/web/restart');
  });

  it('rejects malformed env payloads before calling the ops agent', async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    const res = await envPost(
      new Request('http://localhost/api/ops/env', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ changes: { DEEPSEEK_MODEL: 123 } }),
      }),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
