import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection';
import {
  addJobEvent,
  createJob,
  getJob,
  getNextProcessableJob,
  listJobEvents,
  listJobs,
  transitionJob,
  updateJob,
} from '../src/db/jobs';
import { addVersion, getLatestVersion, listVersions } from '../src/db/versions';
import { addAsset, getAsset, listAssets } from '../src/db/assets';
import { addFeedback, getLatestFeedback, listFeedback } from '../src/db/feedback';
import { addUsage } from '../src/db/usage';
import type { CreateJobInput, JobState } from '../src/domain/job';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vw-repos-'));
  dirs.push(dir);
  return join(dir, 'app.sqlite3');
};
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});
const setup = () => {
  const db = openDb(tempDb());
  dbs.push(db);
  return db;
};
const jobInput = (url = 'https://www.youtube.com/watch?v=abc'): CreateJobInput => ({
  mode: 'url',
  format: 'short',
  targetDurationSec: 60,
  input: { url },
});
function advance(db: ReturnType<typeof openDb>, id: string, from: JobState, to: JobState) {
  expect(transitionJob(db, id, from, to)).toBe(true);
}

describe('jobs repo', () => {
  it('creates a job with input JSON and initial state ingesting', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    expect(job.state).toBe('ingesting');
    expect(job.input).toEqual({ url: 'https://www.youtube.com/watch?v=abc' });
    expect(getJob(db, job.id)?.input).toEqual(job.input);
    expect(listJobEvents(db, job.id).map((e) => e.type)).toContain('job_created');
  });

  it('lists jobs newest first', () => {
    const db = setup();
    const first = createJob(db, jobInput('https://www.youtube.com/watch?v=1'));
    const second = createJob(db, jobInput('https://www.youtube.com/watch?v=2'));
    expect(listJobs(db).map((j) => j.id)).toEqual([second.id, first.id]);
  });

  it('returns the oldest processing job and ignores awaiting review', async () => {
    const db = setup();
    const waiting = createJob(db, jobInput('https://www.youtube.com/watch?v=1'));
    for (const [from, to] of [
      ['ingesting', 'transcribing'],
      ['transcribing', 'planning'],
      ['planning', 'rendering'],
      ['rendering', 'awaiting_video_review'],
    ] as const) {
      advance(db, waiting.id, from, to);
    }
    const older = createJob(db, jobInput('https://www.youtube.com/watch?v=2'));
    await new Promise((r) => setTimeout(r, 5));
    createJob(db, jobInput('https://www.youtube.com/watch?v=3'));
    expect(getNextProcessableJob(db)?.id).toBe(older.id);
  });

  it('transitions only from the expected state and rejects disallowed transitions', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    expect(transitionJob(db, job.id, 'ingesting', 'transcribing')).toBe(true);
    expect(transitionJob(db, job.id, 'ingesting', 'transcribing')).toBe(false);
    expect(() => transitionJob(db, job.id, 'transcribing', 'completed')).toThrow();
  });

  it('applies error, errorState and cancelRequested extras', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    expect(
      transitionJob(db, job.id, 'ingesting', 'failed', { error: 'boom', errorState: 'ingesting' }),
    ).toBe(true);
    expect(getJob(db, job.id)).toMatchObject({ state: 'failed', error: 'boom', errorState: 'ingesting' });
    expect(updateJob(db, job.id, { cancelRequested: true, tokenUsage: 42 })).toBe(true);
    expect(getJob(db, job.id)).toMatchObject({ cancelRequested: true, tokenUsage: 42 });
  });

  it('records a review-gate approval once', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    for (const [from, to] of [
      ['ingesting', 'transcribing'],
      ['transcribing', 'planning'],
      ['planning', 'rendering'],
      ['rendering', 'awaiting_video_review'],
    ] as const) {
      advance(db, job.id, from, to);
    }
    const first = transitionJob(db, job.id, 'awaiting_video_review', 'generating_metadata');
    if (first) addJobEvent(db, job.id, 'video_approved', 'approved');
    const second = transitionJob(db, job.id, 'awaiting_video_review', 'generating_metadata');
    if (second) addJobEvent(db, job.id, 'video_approved', 'approved');
    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(listJobEvents(db, job.id).filter((e) => e.type === 'video_approved')).toHaveLength(1);
  });
});

describe('versions/assets/feedback/usage repos', () => {
  it('auto-numbers versions per job, kind and target', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    const v1 = addVersion(db, { jobId: job.id, kind: 'plan', payload: { title: 'a' }, createdBy: 'generated' });
    const v2 = addVersion(db, { jobId: job.id, kind: 'plan', payload: { title: 'b' }, createdBy: 'generated' });
    const yt = addVersion(db, {
      jobId: job.id,
      kind: 'metadata',
      target: 'youtube',
      payload: { title: 'yt' },
      createdBy: 'generated',
    });
    const ig = addVersion(db, {
      jobId: job.id,
      kind: 'metadata',
      target: 'instagram',
      payload: { caption: 'ig' },
      createdBy: 'generated',
    });
    expect([v1.number, v2.number, yt.number, ig.number]).toEqual([1, 2, 1, 1]);
    expect(yt.target).toBe('youtube');
    expect(getLatestVersion(db, job.id, 'plan')?.payload).toEqual({ title: 'b' });
    expect(getLatestVersion(db, job.id, 'metadata', 'youtube')?.payload).toEqual({ title: 'yt' });
    expect(listVersions(db, job.id, { kind: 'metadata', target: 'instagram' })).toHaveLength(1);
    expect(getLatestVersion(db, job.id, 'video')).toBeNull();
  });

  it('stores assets and looks them up', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    const asset = addAsset(db, { jobId: job.id, kind: 'source', path: '/data/jobs/x/source.mp4', meta: { durationSec: 12 } });
    expect(getAsset(db, asset.id)?.meta).toEqual({ durationSec: 12 });
    expect(getAsset(db, 'missing')).toBeNull();
    expect(listAssets(db, job.id, 'source')).toHaveLength(1);
    expect(listAssets(db, job.id, 'transcript')).toHaveLength(0);
  });

  it('stores feedback and returns the latest for a target', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    addFeedback(db, { jobId: job.id, target: 'video', versionBefore: 1, text: 'faster', action: 'revise' });
    addFeedback(db, { jobId: job.id, target: 'video', versionBefore: 1, text: 'different', action: 'regenerate' });
    expect(listFeedback(db, job.id)).toHaveLength(2);
    expect(getLatestFeedback(db, job.id, 'video')).toMatchObject({ text: 'different', action: 'regenerate' });
    expect(getLatestFeedback(db, job.id, 'metadata')).toBeNull();
  });

  it('inserts usage rows', () => {
    const db = setup();
    const job = createJob(db, jobInput());
    addUsage(db, { jobId: job.id, task: 'plan', provider: 'deepseek', model: 'deepseek-chat', units: 15, estimatedCostUsd: 0.01 });
    const row = db.prepare('SELECT * FROM usage WHERE job_id = ?').get(job.id) as Record<string, unknown>;
    expect(row.units).toBe(15);
    expect(row.estimated_cost_usd).toBeCloseTo(0.01);
  });
});
