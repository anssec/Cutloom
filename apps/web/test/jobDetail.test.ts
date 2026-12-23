import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { addAsset, addVersion, createJob } from '@video-workflow/core/db';
import { GET } from '../src/app/api/jobs/[id]/route';
import { getDb, resetDbForTests } from '../src/lib/db';

let dir = '';
let cookie = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vw-detail-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 's'.repeat(32);
  resetDbForTests();
  cookie = `${SESSION_COOKIE}=${createSessionToken(process.env.SESSION_SECRET)}`;
});
afterEach(() => {
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
});

function createTestJob() {
  return createJob(getDb(), {
    mode: 'url',
    format: 'short',
    targetDurationSec: 60,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
}

describe('GET /api/jobs/[id]', () => {
  it('returns the job, versions with mediaUrl for videos, and metadata payloads', async () => {
    const job = createTestJob();
    addVersion(getDb(), {
      jobId: job.id,
      kind: 'video',
      payload: { assetId: 'asset-1', durationSec: 5, format: 'short', resolution: '1080p' },
      createdBy: 'generated',
    });
    addVersion(getDb(), {
      jobId: job.id,
      kind: 'metadata',
      target: 'youtube',
      payload: { title: 'Title', description: 'Description', tags: ['a'] },
      createdBy: 'generated',
    });
    const res = await GET(new Request(`http://localhost/api/jobs/${job.id}`, { headers: { cookie } }), {
      params: Promise.resolve({ id: job.id }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      job: { id: string; state: string };
      events: unknown[];
      feedback: unknown[];
      assets: unknown[];
      versions: Array<{ kind: string; target: string; mediaUrl?: string; payload: unknown }>;
    };
    expect(body.job).toMatchObject({ id: job.id, state: 'ingesting' });
    expect(Array.isArray(body.events)).toBe(true);
    expect(Array.isArray(body.feedback)).toBe(true);
    expect(Array.isArray(body.assets)).toBe(true);
    const video = body.versions.find((version) => version.kind === 'video')!;
    expect(video.mediaUrl).toBe(`/api/jobs/${job.id}/media/asset-1`);
    const metadata = body.versions.find(
      (version) => version.kind === 'metadata' && version.target === 'youtube',
    )!;
    expect(metadata.payload).toEqual({ title: 'Title', description: 'Description', tags: ['a'] });
  });

  it('derives an editable caption track for jobs created before caption versions existed', async () => {
    const job = createTestJob();
    const transcriptDir = join(dir, 'audio');
    mkdirSync(transcriptDir, { recursive: true });
    const transcriptPath = join(transcriptDir, 'transcript.json');
    writeFileSync(
      transcriptPath,
      JSON.stringify({
        language: 'hi',
        text: 'नमस्ते दोस्तों',
        words: [
          { start: 0, end: 0.5, text: 'नमस्ते' },
          { start: 0.5, end: 1, text: 'दोस्तों' },
        ],
      }),
    );
    addAsset(getDb(), { jobId: job.id, kind: 'transcript', path: transcriptPath });
    const res = await GET(new Request(`http://localhost/api/jobs/${job.id}`, { headers: { cookie } }), {
      params: Promise.resolve({ id: job.id }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { derivedCaptions?: { language?: string; cues: Array<{ text: string }> } };
    expect(body.derivedCaptions).toMatchObject({
      language: 'hi',
      cues: [{ startSec: 0, endSec: 1, text: 'namaste doston' }],
    });
  });

  it('returns 404 for an unknown job and 401 without auth', async () => {
    const missing = await GET(new Request('http://localhost/api/jobs/missing', { headers: { cookie } }), {
      params: Promise.resolve({ id: 'missing' }),
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'not_found' });
    const job = createTestJob();
    const unauth = await GET(new Request(`http://localhost/api/jobs/${job.id}`), {
      params: Promise.resolve({ id: job.id }),
    });
    expect(unauth.status).toBe(401);
  });
});
