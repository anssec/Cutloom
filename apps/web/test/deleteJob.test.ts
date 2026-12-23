import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { createJob, getJob, touchWorkerHeartbeat, transitionJob } from '@video-workflow/core/db';
import { DELETE } from '../src/app/api/jobs/[id]/route';
import { getDb, resetDbForTests } from '../src/lib/db';

const dirs: string[] = [];
let cookie = '';
let dataDir = '';

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'vw-delete-'));
  dirs.push(dataDir);
  process.env.DATA_DIR = dataDir;
  process.env.SESSION_SECRET = 's'.repeat(32);
  resetDbForTests();
  cookie = `${SESSION_COOKIE}=${createSessionToken(process.env.SESSION_SECRET)}`;
});

afterEach(() => {
  resetDbForTests();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function request(id: string, withCookie = true, query = ''): Request {
  return new Request(`http://localhost/api/jobs/${id}${query}`, {
    method: 'DELETE',
    headers: withCookie ? { cookie } : {},
  });
}

describe('DELETE /api/jobs/[id]', () => {
  it('requires auth and returns not found for a missing job', async () => {
    const missing = await DELETE(request('missing', false), { params: Promise.resolve({ id: 'missing' }) });
    expect(missing.status).toBe(401);
    const authed = await DELETE(request('missing'), { params: Promise.resolve({ id: 'missing' }) });
    expect(authed.status).toBe(404);
  });

  it('permanently deletes a topic job and its files', async () => {
    const job = createJob(getDb(), {
      mode: 'topic',
      format: 'short',
      targetDurationSec: 60,
      input: { topic: 'history of coffee' },
    });
    expect(transitionJob(getDb(), job.id, 'researching', 'awaiting_subtopic')).toBe(true);
    const jobDir = join(dataDir, 'jobs', job.id);
    mkdirSync(join(jobDir, 'render'), { recursive: true });
    writeFileSync(join(jobDir, 'render', 'video-v1.mp4'), 'fake video');
    const res = await DELETE(request(job.id), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getJob(getDb(), job.id)).toBeNull();
    const check = async () => {
      const { existsSync } = await import('node:fs');
      return existsSync(jobDir);
    };
    expect(await check()).toBe(false);
  });

  it('refuses to delete while a job is processing', async () => {
    const job = createJob(getDb(), {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    const res = await DELETE(request(job.id), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'job_processing' });
    expect(getJob(getDb(), job.id)).not.toBeNull();
  });

  it('force-deletes a stuck processing job when no worker heartbeat is recent', async () => {
    const job = createJob(getDb(), {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    const res = await DELETE(request(job.id, true, '?force=1'), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getJob(getDb(), job.id)).toBeNull();
  });

  it('reports worker_running (no force offer) while a live worker is processing', async () => {
    const job = createJob(getDb(), {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    touchWorkerHeartbeat(getDb());
    const res = await DELETE(request(job.id), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'worker_running' });
    expect(getJob(getDb(), job.id)).not.toBeNull();
  });

  it('refuses the force path while a worker heartbeat is fresh', async () => {
    const job = createJob(getDb(), {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    touchWorkerHeartbeat(getDb());
    const res = await DELETE(request(job.id, true, '?force=1'), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'worker_running' });
    expect(getJob(getDb(), job.id)).not.toBeNull();
  });

  it('force-deletes a stuck job again once the worker heartbeat goes stale', async () => {
    const job = createJob(getDb(), {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    touchWorkerHeartbeat(getDb(), new Date(Date.now() - 10 * 60_000));
    const res = await DELETE(request(job.id, true, '?force=1'), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(200);
    expect(getJob(getDb(), job.id)).toBeNull();
  });
});
