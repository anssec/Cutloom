import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '@video-workflow/core/db';
import { addJobEvent, createJob, getJob, listJobEvents, transitionJob, updateJob } from '@video-workflow/core/db';
import { runJob, runNextJob, type StepContext, type WorkerRuntime } from '../src/runner';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
const setups: Array<{ db: ReturnType<typeof openDb>; jobId: string; dataDir: string }> = [];

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'vw-runner-'));
  dirs.push(dir);
  process.env.DATA_DIR = dir;
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, {
    mode: 'url',
    format: 'short',
    targetDurationSec: 60,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
  const value = { db, jobId: job.id, dataDir: dir };
  setups.push(value);
  return value;
}

function advanceTo(state: 'rendering' | 'awaiting_video_review') {
  const setupValue = setup();
  const { db, jobId } = setupValue;
  const path: Array<[string, string]> = [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
  ];
  for (const [from, to] of path) {
    expect(transitionJob(db, jobId, from as never, to as never)).toBe(true);
  }
  if (state === 'awaiting_video_review') {
    expect(transitionJob(db, jobId, 'rendering', 'awaiting_video_review')).toBe(true);
  }
  return setupValue;
}

afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  setups.splice(0);
});

describe('runNextJob', () => {
  it('advances through handlers until a state with no handler', async () => {
    const { db, jobId } = setup();
    const steps = {
      ingesting: async (ctx: StepContext) => {
        transitionJob(ctx.db, ctx.job.id, 'ingesting', 'transcribing');
      },
      transcribing: async (ctx: StepContext) => {
        transitionJob(ctx.db, ctx.job.id, 'transcribing', 'planning');
      },
    } satisfies WorkerRuntime['steps'];
    const ran = await runNextJob(db, { steps, pollMs: 1 });
    expect(ran).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
  });

  it('returns false when there is no processable job', async () => {
    const { db } = setup();
    const { db: emptyDb } = (() => {
      const dir = mkdtempSync(join(tmpdir(), 'vw-runner-empty-'));
      dirs.push(dir);
      return { db: openDb(join(dir, 'empty.sqlite3')) };
    })();
    const ran = await runNextJob(emptyDb, { steps: { ingesting: async () => {} }, pollMs: 1 });
    expect(ran).toBe(false);
    expect(getJob(db, setups[0].jobId)?.state).toBe('ingesting');
  });

  it('marks a handler failure as failed with errorState and message', async () => {
    const { db, jobId } = setup();
    const steps = {
      ingesting: async () => {
        throw new Error('boom');
      },
    } satisfies WorkerRuntime['steps'];
    await runNextJob(db, { steps, pollMs: 1 });
    const job = getJob(db, jobId)!;
    expect(job).toMatchObject({ state: 'failed', errorState: 'ingesting' });
    expect(job.error).toContain('boom');
    expect(listJobEvents(db, jobId).some((e) => e.type === 'job_failed')).toBe(true);
  });

  it('marks a handler that does not advance the job as failed', async () => {
    const { db, jobId } = setup();
    const steps = {
      ingesting: async () => {},
    } satisfies WorkerRuntime['steps'];
    await runNextJob(db, { steps, pollMs: 1 });
    const job = getJob(db, jobId)!;
    expect(job.state).toBe('failed');
    expect(job.error).toContain('did not advance');
  });

  it('writes log lines under jobs/<id>/logs/worker.log', async () => {
    const { db, jobId, dataDir } = setup();
    const steps = {
      ingesting: async (ctx: StepContext) => {
        ctx.log('hello from step');
        transitionJob(ctx.db, ctx.job.id, 'ingesting', 'transcribing');
      },
    } satisfies WorkerRuntime['steps'];
    await runNextJob(db, { steps, pollMs: 1 });
    const logPath = join(dataDir, 'jobs', jobId, 'logs', 'worker.log');
    expect(existsSync(logPath)).toBe(true);
    expect(readFileSync(logPath, 'utf8')).toContain('hello from step');
    expect(readFileSync(logPath, 'utf8')).toContain('step ingesting started');
  });

  it('honours cancellation during a step and ends cancelled, not awaiting review', async () => {
    const { db, jobId } = advanceTo('rendering');
    let release: (() => void) | undefined;
    const stepStarted = new Promise<void>((resolve) => {
      release = resolve;
    });
    const steps = {
      rendering: async (ctx: StepContext) => {
        release?.();
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 2000);
          ctx.signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          });
        });
        // This must never be reached after cancel: the job should not reach awaiting review.
        addJobEvent(ctx.db, ctx.job.id, 'awaiting_video_review', 'WRONG');
        transitionJob(ctx.db, ctx.job.id, 'rendering', 'awaiting_video_review');
      },
    } satisfies WorkerRuntime['steps'];
    const runPromise = runJob(db, jobId, { steps, pollMs: 1, cancelPollMs: 5 });
    await stepStarted;
    updateJob(db, jobId, { cancelRequested: true });
    await runPromise;
    expect(getJob(db, jobId)!.state).toBe('cancelled');
    expect(listJobEvents(db, jobId).some((e) => e.type === 'cancelled')).toBe(true);
    expect(listJobEvents(db, jobId).some((e) => e.type === 'awaiting_video_review')).toBe(false);
  });
});

describe('runJob', () => {
  it('stops at an awaiting review state', async () => {
    const { db, jobId } = advanceTo('rendering');
    const steps = {
      rendering: async (ctx: StepContext) => {
        transitionJob(ctx.db, ctx.job.id, 'rendering', 'awaiting_video_review');
        addJobEvent(ctx.db, ctx.job.id, 'video_ready', 'Video ready');
      },
    } satisfies WorkerRuntime['steps'];
    await runNextJob(db, { steps, pollMs: 1 });
    expect(getJob(db, jobId)!.state).toBe('awaiting_video_review');
  });

  it('does not pick a job whose state has no handler', async () => {
    const { db } = setup();
    const ran = await runNextJob(db, { steps: { transcribing: async () => {} }, pollMs: 1 });
    expect(ran).toBe(false);
  });

  it('cancels when a non-signal-aware step finishes into an awaiting state after cancel was requested', async () => {
    const { db, jobId } = advanceTo('rendering');
    const steps = {
      rendering: async (ctx: StepContext) => {
        updateJob(ctx.db, jobId, { cancelRequested: true });
        await new Promise((resolve) => setTimeout(resolve, 30));
        transitionJob(ctx.db, jobId, 'rendering', 'awaiting_video_review');
        addJobEvent(ctx.db, jobId, 'video_ready', 'ready');
      },
    } satisfies WorkerRuntime['steps'];
    await runNextJob(db, { steps, pollMs: 1, cancelPollMs: 5 });
    expect(getJob(db, jobId)!.state).toBe('cancelled');
  });

  it('writes logs under runtime.dataDir when provided', async () => {
    const { db, jobId } = setup();
    const otherDir = mkdtempSync(join(tmpdir(), 'vw-runner-runtime-'));
    dirs.push(otherDir);
    const steps = {
      ingesting: async (ctx: StepContext) => {
        ctx.log('runtime dir test');
        transitionJob(ctx.db, ctx.job.id, 'ingesting', 'transcribing');
      },
    } satisfies WorkerRuntime['steps'];
    await runNextJob(db, { steps, pollMs: 1, dataDir: otherDir });
    expect(existsSync(join(otherDir, 'jobs', jobId, 'logs', 'worker.log'))).toBe(true);
  });
});
