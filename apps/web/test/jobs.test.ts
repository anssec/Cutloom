import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { getJob } from '@video-workflow/core/db';
import { GET, POST } from '../src/app/api/jobs/route';
import { getDb, resetDbForTests } from '../src/lib/db';

const dirs: string[] = [];
let cookie = '';
let dataDir = '';

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'vw-jobs-'));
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

function jobRequest(body: unknown): Request {
  return new Request('http://localhost/api/jobs', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const urlJob = {
  mode: 'url',
  format: 'short',
  input: { url: 'https://www.youtube.com/watch?v=abc' },
};

function writeUpload(uploadId: string, fileName = 'clip.mp4', size = 1234) {
  const dir = join(dataDir, 'uploads');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, uploadId), new Uint8Array(16));
  writeFileSync(join(dir, `${uploadId}.json`), JSON.stringify({ id: uploadId, fileName, size, contentType: 'video/mp4', createdAt: new Date().toISOString() }));
}

describe('POST /api/jobs', () => {
  it('requires auth', async () => {
    const res = await POST(
      new Request('http://localhost/api/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(urlJob),
      }),
    );
    expect(res.status).toBe(401);
  });

  it('creates a URL job in ingesting state with defaults', async () => {
    const res = await POST(jobRequest(urlJob));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { job: { id: string } };
    const job = getJob(getDb(), body.job.id)!;
    expect(job.state).toBe('ingesting');
    expect(job.input).toEqual({ url: 'https://www.youtube.com/watch?v=abc' });
    expect(job.targetDurationSec).toBe(60);
    expect(job.format).toBe('short');
  });

  it('creates an upload job from an existing sidecar', async () => {
    writeUpload('upload-1');
    const res = await POST(
      jobRequest({ mode: 'upload', format: 'long', targetDurationSec: 600, input: { uploadId: 'upload-1' } }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { job: { id: string } };
    const job = getJob(getDb(), body.job.id)!;
    expect(job.input).toEqual({ uploadId: 'upload-1', fileName: 'clip.mp4' });
    expect(job.targetDurationSec).toBe(600);
  });

  it('rejects private URLs, creates topic jobs and rejects invalid topics', async () => {
    const privateUrl = await POST(jobRequest({ ...urlJob, input: { url: 'http://192.168.1.5/x' } }));
    expect(privateUrl.status).toBe(400);
    const topic = await POST(jobRequest({ mode: 'topic', format: 'short', input: { topic: 'history of coffee' } }));
    expect(topic.status).toBe(201);
    const topicBody = (await topic.json()) as { job: { id: string } };
    expect(getJob(getDb(), topicBody.job.id)).toMatchObject({
      state: 'researching',
      mode: 'topic',
      input: { topic: 'history of coffee' },
    });
    const bad = await POST(jobRequest({ mode: 'topic', format: 'short', input: { topic: 'x' } }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'invalid_topic' });
  });

  it('rejects out-of-range durations', async () => {
    const tooLong = await POST(jobRequest({ ...urlJob, targetDurationSec: 91 }));
    expect(tooLong.status).toBe(400);
    const tooShort = await POST(jobRequest({ ...urlJob, format: 'long', targetDurationSec: 299 }));
    expect(tooShort.status).toBe(400);
  });

  it('rejects a missing or empty upload', async () => {
    const missing = await POST(
      jobRequest({ mode: 'upload', format: 'short', input: { uploadId: 'does-not-exist' } }),
    );
    expect(missing.status).toBe(400);
    writeUpload('empty-1', 'clip.mp4', 0);
    const empty = await POST(jobRequest({ mode: 'upload', format: 'short', input: { uploadId: 'empty-1' } }));
    expect(empty.status).toBe(400);
  });
});

describe('GET /api/jobs', () => {
  it('requires auth', async () => {
    const res = await GET(new Request('http://localhost/api/jobs'));
    expect(res.status).toBe(401);
  });

  it('returns jobs newest first', async () => {
    const first = (await (await POST(jobRequest(urlJob))).json()) as { job: { id: string } };
    const second = (await (
      await POST(jobRequest({ ...urlJob, input: { url: 'https://example.com/other.mp4' } }))
    ).json()) as { job: { id: string } };
    const res = await GET(new Request('http://localhost/api/jobs', { headers: { cookie } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { jobs: Array<{ id: string }> };
    expect(body.jobs.map((j) => j.id)).toEqual([second.job.id, first.job.id]);
  });
});
