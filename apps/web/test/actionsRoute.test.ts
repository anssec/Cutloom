import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { addVersion, createJob, getJob, listVersions, transitionJob } from '@video-workflow/core/db';
import type { JobState } from '@video-workflow/core/domain';
import { POST } from '../src/app/api/jobs/[id]/actions/route';
import { getDb, resetDbForTests } from '../src/lib/db';

let dir = '';
let cookie = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vw-actions-route-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 's'.repeat(32);
  resetDbForTests();
  cookie = `${SESSION_COOKIE}=${createSessionToken(process.env.SESSION_SECRET)}`;
});
afterEach(() => {
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
});

const PATHS: Record<string, Array<[JobState, JobState]>> = {
  awaiting_video_review: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
  ],
  awaiting_metadata_review: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
    ['awaiting_video_review', 'generating_metadata'],
    ['generating_metadata', 'awaiting_metadata_review'],
  ],
};

function setup(target: keyof typeof PATHS) {
  const db = getDb();
  const job = createJob(db, {
    mode: 'url',
    format: 'short',
    targetDurationSec: 60,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
  for (const [from, to] of PATHS[target]) {
    expect(transitionJob(db, job.id, from, to)).toBe(true);
  }
  return { db, jobId: job.id };
}

async function postAction(jobId: string, body: unknown, withAuth = true) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (withAuth) headers.cookie = cookie;
  return POST(
    new Request(`http://localhost/api/jobs/${jobId}/actions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: jobId }) },
  );
}

describe('POST /api/jobs/[id]/actions', () => {
  it('requires auth', async () => {
    const { jobId } = setup('awaiting_video_review');
    const res = await postAction(jobId, { action: 'approve_video' }, false);
    expect(res.status).toBe(401);
  });

  it('lets only the first approve_video win', async () => {
    const { db, jobId } = setup('awaiting_video_review');
    const first = await postAction(jobId, { action: 'approve_video' });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { job: { state: string } }).job.state).toBe('generating_metadata');
    const second = await postAction(jobId, { action: 'approve_video' });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: 'invalid_state' });
    expect(getJob(db, jobId)!.state).toBe('generating_metadata');
  });

  it('rejects empty feedback with 400', async () => {
    const { db, jobId } = setup('awaiting_video_review');
    const res = await postAction(jobId, { action: 'request_video_changes', feedback: '   ' });
    expect(res.status).toBe(400);
    expect(getJob(db, jobId)!.state).toBe('awaiting_video_review');
  });

  it('saves valid YouTube metadata as an owner edit and rejects invalid metadata', async () => {
    const { db, jobId } = setup('awaiting_metadata_review');
    const valid = { title: 'My title', description: 'My description', tags: ['one'] };
    const ok = await postAction(jobId, { action: 'save_metadata', platform: 'youtube', metadata: valid });
    expect(ok.status).toBe(200);
    const versions = listVersions(db, jobId, { kind: 'metadata', target: 'youtube' });
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ createdBy: 'owner_edit', payload: valid });
    const invalid = await postAction(jobId, {
      action: 'save_metadata',
      platform: 'youtube',
      metadata: { title: '', description: '', tags: [] },
    });
    expect(invalid.status).toBe(400);
    expect(listVersions(db, jobId, { kind: 'metadata', target: 'youtube' })).toHaveLength(1);
  });

  it('re-renders the current plan without re-planning', async () => {
    const { db, jobId } = setup('awaiting_video_review');
    const res = await postAction(jobId, { action: 'rerender_video' });
    expect(res.status).toBe(200);
    expect(getJob(db, jobId)!.state).toBe('rendering');
    const again = await postAction(jobId, { action: 'rerender_video' });
    expect(again.status).toBe(409);
  });

  it('saves edited captions and starts a re-render from video review', async () => {
    const { db, jobId } = setup('awaiting_video_review');
    addVersion(db, {
      jobId,
      kind: 'captions',
      payload: { language: 'hi', cues: [{ startSec: 0, endSec: 2, text: 'old spelling' }] },
      createdBy: 'generated',
    });
    const res = await postAction(jobId, {
      action: 'save_captions',
      captions: { language: 'hi', cues: [{ startSec: 0, endSec: 2, text: 'fixed spelling' }] },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { job: { state: string } }).job.state).toBe('rendering');
    const versions = listVersions(db, jobId, { kind: 'captions' });
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({
      createdBy: 'owner_edit',
      payload: { cues: [{ text: 'fixed spelling' }] },
    });
    const invalid = await postAction(jobId, { action: 'save_captions', captions: { cues: [] } });
    expect(invalid.status).toBe(400);
  });

  it('returns 404 for an unknown job', async () => {
    const res = await postAction('missing', { action: 'complete' });
    expect(res.status).toBe(404);
  });
});
