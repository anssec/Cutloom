import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { addAsset, createJob } from '@video-workflow/core/db';
import { GET } from '../src/app/api/jobs/[id]/media/[assetId]/route';
import { getDb, resetDbForTests } from '../src/lib/db';

let dir = '';
let cookie = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vw-media-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 's'.repeat(32);
  resetDbForTests();
  cookie = `${SESSION_COOKIE}=${createSessionToken(process.env.SESSION_SECRET)}`;
});
afterEach(() => {
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
});

function setup(bytes = '0123456789') {
  const db = getDb();
  const job = createJob(db, {
    mode: 'url',
    format: 'short',
    targetDurationSec: 60,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
  const jobDir = join(dir, 'jobs', job.id);
  mkdirSync(jobDir, { recursive: true });
  const file = join(jobDir, 'video.mp4');
  writeFileSync(file, bytes);
  const asset = addAsset(db, { jobId: job.id, kind: 'render', path: file });
  return { db, jobId: job.id, assetId: asset.id };
}

function getMedia(
  jobId: string,
  assetId: string,
  opts: { range?: string; download?: boolean; auth?: boolean } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.auth !== false) headers.cookie = cookie;
  if (opts.range) headers.range = opts.range;
  const query = opts.download ? '?download=1' : '';
  return GET(new Request(`http://localhost/api/jobs/${jobId}/media/${assetId}${query}`, { headers }), {
    params: Promise.resolve({ id: jobId, assetId }),
  });
}

describe('GET /api/jobs/[id]/media/[assetId]', () => {
  it('serves the full file with video headers', async () => {
    const { jobId, assetId } = setup();
    const res = await getMedia(jobId, assetId);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-length')).toBe('10');
    expect(await res.text()).toBe('0123456789');
  });

  it('serves byte ranges with 206 and the right headers', async () => {
    const { jobId, assetId } = setup();
    const res = await getMedia(jobId, assetId, { range: 'bytes=2-5' });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(res.headers.get('content-length')).toBe('4');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(await res.text()).toBe('2345');
  });

  it('supports open-ended and suffix ranges', async () => {
    const { jobId, assetId } = setup();
    const open = await getMedia(jobId, assetId, { range: 'bytes=7-' });
    expect(open.status).toBe(206);
    expect(open.headers.get('content-range')).toBe('bytes 7-9/10');
    expect(await open.text()).toBe('789');
    const suffix = await getMedia(jobId, assetId, { range: 'bytes=-3' });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get('content-range')).toBe('bytes 7-9/10');
    expect(await suffix.text()).toBe('789');
  });

  it('returns 416 for an unsatisfiable range', async () => {
    const { jobId, assetId } = setup();
    const res = await getMedia(jobId, assetId, { range: 'bytes=20-30' });
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */10');
  });

  it('adds an attachment disposition when download=1', async () => {
    const { jobId, assetId } = setup();
    const res = await getMedia(jobId, assetId, { download: true });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('content-disposition')).toContain('video.mp4');
  });

  it('serves assets whose stored path is a legacy container path (/data/...)', async () => {
    const { db, jobId } = setup('legacy-bytes');
    const legacyPath = `/data/jobs/${jobId}/video.mp4`;
    const asset = addAsset(db, { jobId, kind: 'render', path: legacyPath });
    const res = await getMedia(jobId, asset.id);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(await res.text()).toBe('legacy-bytes');
  });

  it('rejects a path that escapes the data directory', async () => {
    const { db, jobId } = setup();
    const asset = addAsset(db, { jobId, kind: 'render', path: '/etc/passwd' });
    expect((await getMedia(jobId, asset.id)).status).toBe(404);
  });

  it('requires auth and rejects a mismatched job/asset pair', async () => {
    const { db, jobId, assetId } = setup();
    expect((await getMedia(jobId, assetId, { auth: false })).status).toBe(401);
    const other = createJob(db, {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://example.com/other.mp4' },
    });
    expect((await getMedia(other.id, assetId)).status).toBe(404);
    expect((await getMedia(jobId, 'missing')).status).toBe(404);
  });
});
