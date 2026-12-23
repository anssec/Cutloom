import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import {
  addAsset,
  addFeedback,
  addVersion,
  createJob,
  getJob,
  getLatestVersion,
  listVersions,
  openDb,
  transitionJob,
} from '@video-workflow/core/db';
import type { JobFormat, Transcript } from '@video-workflow/core/domain';
import type { StepContext } from '../src/runner';
import { createPlanStep } from '../src/steps/plan';
import type { StepDeps } from '../src/steps/types';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function makeLlm(handler: (args: { task: string; system: string; user: string }) => unknown | Promise<unknown>): StepDeps['llm'] {
  return {
    async completeJson<T>(args: {
      task: string;
      system: string;
      user: string;
      schema: ZodType<T>;
      temperature?: number;
    }): Promise<{ data: T; usage: { promptTokens: number; completionTokens: number } }> {
      const data = await handler({ task: args.task, system: args.system, user: args.user });
      return { data: data as T, usage: { promptTokens: 10, completionTokens: 5 } };
    },
  };
}

function makeDeps(llm: StepDeps['llm']): StepDeps {
  return {
    probeMedia: async () => {
      throw new Error('unused');
    },
    downloadUrl: async () => {
      throw new Error('unused');
    },
    transcribeAudio: async () => {
      throw new Error('unused');
    },
    renderVideo: async () => {
      throw new Error('unused');
    },
    llm,
    config: { whisperModel: 'small', whisperPython: 'python3', transcribeScript: '/app/tools/transcribe.py' },
  };
}

function setup(
  format: JobFormat,
  transcript: Transcript,
  sourceDurationSec: number,
  targetDurationSec = 60,
) {
  const dir = mkdtempSync(join(tmpdir(), 'vw-plan-'));
  dirs.push(dir);
  process.env.DATA_DIR = dir;
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, {
    mode: 'url',
    format,
    targetDurationSec,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
  expect(transitionJob(db, job.id, 'ingesting', 'transcribing')).toBe(true);
  expect(transitionJob(db, job.id, 'transcribing', 'planning')).toBe(true);
  addAsset(db, {
    jobId: job.id,
    kind: 'source',
    path: join(dir, 'source.mp4'),
    meta: { durationSec: sourceDurationSec, width: 1280, height: 720, fps: 30, hasVideo: true, hasAudio: true },
  });
  const transcriptPath = join(dir, 'transcript.json');
  writeFileSync(transcriptPath, JSON.stringify(transcript));
  addAsset(db, { jobId: job.id, kind: 'transcript', path: transcriptPath });
  const ctx: StepContext = {
    db,
    job: getJob(db, job.id)!,
    dataDir: dir,
    signal: new AbortController().signal,
    log: () => {},
  };
  return { dir, db, jobId: job.id, ctx };
}

const shortTranscript: Transcript = {
  language: 'en',
  text: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu',
  words: Array.from({ length: 12 }, (_, index) => ({
    start: index * 2.5,
    end: index * 2.5 + 2,
    text: ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu'][index],
  })),
};

describe('createPlanStep', () => {
  it('plans segments, writes a plan version and advances to rendering', async () => {
    const { db, jobId, ctx } = setup('short', shortTranscript, 60);
    const tasks: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        tasks.push(task);
        if (task === 'plan_candidates') {
          return {
            segments: [
              { start: 0, end: 10, reason: 'hook', score: 90 },
              { start: 5, end: 9, reason: 'overlap', score: 80 },
            ],
          };
        }
        if (task === 'plan_header') return { title: 'My title', hookText: 'Great hook' };
        throw new Error(`unexpected task ${task}`);
      }),
    );
    await createPlanStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('rendering');
    expect(tasks).toEqual(['plan_candidates', 'plan_header']);
    const planVersion = getLatestVersion(db, jobId, 'plan')!;
    expect(planVersion.payload).toMatchObject({ title: 'My title', hookText: 'Great hook' });
    expect((planVersion.payload as { segments: Array<{ start: number; end: number }> }).segments).toEqual([
      { start: 0, end: 10, reason: 'hook', score: 90 },
    ]);
    const usage = db.prepare('SELECT COUNT(*) AS n FROM usage WHERE job_id = ?').get(jobId) as { n: number };
    expect(usage.n).toBe(2);
    expect(getJob(db, jobId)!.tokenUsage).toBe(30);
  });

  it('tightens long pauses inside the selected clip into natural beats', async () => {
    const spacedTranscript: Transcript = {
      language: 'en',
      text: 'Hello world. Next part.',
      words: [
        { text: 'Hello', start: 0, end: 0.4 },
        { text: 'world.', start: 0.4, end: 0.8 },
        { text: 'Next', start: 5, end: 5.4 },
        { text: 'part.', start: 5.4, end: 5.8 },
      ],
    };
    const { db, jobId, ctx } = setup('short', spacedTranscript, 10);
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        if (task === 'plan_candidates') return { segments: [{ start: 0, end: 5.8, reason: 'clip', score: 90 }] };
        if (task === 'plan_header') return { title: 'Tight', hookText: 'Hook' };
        throw new Error(`unexpected task ${task}`);
      }),
    );
    await createPlanStep(stepDeps)(ctx);
    const planVersion = getLatestVersion(db, jobId, 'plan')!;
    const segments = (planVersion.payload as { segments: Array<{ start: number; end: number }> }).segments;
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ start: 0, end: 1.25 });
    expect(segments[1]).toMatchObject({ start: 5, end: 5.8 });
  });

  it('passes owner feedback into the planning prompt', async () => {
    const { db, jobId, ctx } = setup('short', shortTranscript, 60);
    addFeedback(db, { jobId, target: 'video', versionBefore: 0, text: 'make it faster', action: 'revise' });
    const prompts: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task, user }) => {
        prompts.push(user);
        if (task === 'plan_candidates') return { segments: [{ start: 0, end: 10, reason: 'hook', score: 90 }] };
        return { title: 'Title', hookText: 'Hook' };
      }),
    );
    await createPlanStep(stepDeps)(ctx);
    expect(prompts.some((prompt) => prompt.includes('make it faster'))).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('rendering');
  });

  it('splits long transcripts into overlapping windows and merges candidates', async () => {
    const words = Array.from({ length: 2800 }, (_, index) => ({
      start: index * 0.1,
      end: index * 0.1 + 0.1,
      text: 'abcdefghij',
    }));
    const result = { language: 'en', text: words.map((word) => word.text).join(' '), words };
    const { db, jobId, ctx } = setup('long', result, 400, 300);
    const tasks: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        tasks.push(task);
        if (task === 'plan_candidates') {
          return { segments: [{ start: 0, end: 10, reason: 'candidate', score: 90 }] };
        }
        return { title: 'Long title', hookText: 'Long hook' };
      }),
    );
    await createPlanStep(stepDeps)(ctx);
    expect(tasks.filter((task) => task === 'plan_candidates').length).toBe(2);
    expect(getJob(db, jobId)!.state).toBe('rendering');
    const version = getLatestVersion(db, jobId, 'plan')!;
    expect((version.payload as { segments: Array<{ start: number; end: number }> }).segments.length).toBe(1);
  });

  it('includes previous segments when regenerating', async () => {
    const { db, jobId, ctx } = setup('short', shortTranscript, 60);
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: { title: 'Old', segments: [{ start: 1, end: 2, reason: 'old pick' }] },
      createdBy: 'generated',
    });
    addFeedback(db, { jobId, target: 'video', versionBefore: 0, text: '', action: 'regenerate' });
    const prompts: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task, user }) => {
        prompts.push(user);
        if (task === 'plan_candidates') return { segments: [{ start: 0, end: 10, reason: 'new pick', score: 90 }] };
        return { title: 'New', hookText: 'New hook' };
      }),
    );
    await createPlanStep(stepDeps)(ctx);
    const candidatePrompt = prompts[0];
    expect(candidatePrompt).toContain('old pick');
    expect(candidatePrompt.toLowerCase()).toContain('different');
    expect(listVersions(db, jobId, { kind: 'plan' })).toHaveLength(2);
  });

  it('rejects a candidate reply that does not match the schema', async () => {
    const { db, jobId, ctx } = setup('short', shortTranscript, 60);
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        if (task === 'plan_candidates') return { segments: [{ start: 'bad', end: 10, reason: 'x' }] };
        return { title: 'Title', hookText: 'Hook' };
      }),
    );
    await expect(createPlanStep(stepDeps)(ctx)).rejects.toThrow();
    expect(getJob(db, jobId)!.state).toBe('planning');
  });
});

describe('multi-clip planning', () => {
  it('creates multiple titled, non-overlapping highlight plans for a long short-job source', async () => {
    const { db, jobId, ctx } = setup('short', shortTranscript, 300, 45);
    const prompts: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task, user }) => {
        prompts.push(user);
        if (task === 'plan_candidates') {
          return {
            segments: [
              { start: 0, end: 40, title: 'Hook one', hookText: 'Start here', reason: 'strong opening', score: 95 },
              { start: 30, end: 60, title: 'Overlap', reason: 'overlaps', score: 90 },
              { start: 100, end: 130, title: 'Second story', reason: 'story', score: 80 },
              { start: 180, end: 220, title: 'Third idea', reason: 'idea', score: 70 },
            ],
          };
        }
        throw new Error(`unexpected task ${task}`);
      }),
    );
    await createPlanStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('rendering');
    const payload = getLatestVersion(db, jobId, 'plan')!.payload as {
      title: string;
      clips: Array<{ title: string; score: number; segments: Array<{ start: number; end: number }> }>;
    };
    expect(payload.clips).toHaveLength(3);
    expect(payload.clips.map((clip) => clip.title)).toEqual(['Hook one', 'Second story', 'Third idea']);
    expect(payload.clips[0].segments[0]).toMatchObject({ start: 0, end: 40 });
    expect(prompts[0]).toContain('non-overlapping');
    expect(prompts[0]).toContain('3');
  });
});

describe('plan transcript loading', () => {
  it('fails when no source asset exists', async () => {
    const { db, jobId, ctx } = setup('short', shortTranscript, 60);
    db.prepare("DELETE FROM assets WHERE job_id = ? AND kind = 'source'").run(jobId);
    const stepDeps = makeDeps(
      makeLlm(() => {
        throw new Error('must not call LLM');
      }),
    );
    await expect(createPlanStep(stepDeps)(ctx)).rejects.toThrow(/source/i);
  });
});
