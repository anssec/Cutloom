import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import {
  addAsset,
  addVersion,
  createJob,
  getJob,
  getLatestVersion,
  listVersions,
  openDb,
  transitionJob,
  updateJob,
} from '@video-workflow/core/db';
import type { JobFormat, Transcript } from '@video-workflow/core/domain';
import type { StepContext } from '../src/runner';
import { createMetadataStep } from '../src/steps/metadata';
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
      return { data: data as T, usage: { promptTokens: 12, completionTokens: 8 } };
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

function setup(format: JobFormat) {
  const dir = mkdtempSync(join(tmpdir(), 'vw-metadata-'));
  dirs.push(dir);
  process.env.DATA_DIR = dir;
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, {
    mode: 'url',
    format,
    targetDurationSec: format === 'short' ? 60 : 600,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
  for (const [from, to] of [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
    ['awaiting_video_review', 'generating_metadata'],
  ] as const) {
    expect(transitionJob(db, job.id, from, to)).toBe(true);
  }
  addVersion(db, {
    jobId: job.id,
    kind: 'plan',
    payload: {
      title: 'My title',
      hookText: 'My hook',
      segments: [{ start: 0, end: 10, reason: 'hook' }],
    },
    createdBy: 'generated',
  });
  const transcript: Transcript = {
    language: 'en',
    text: 'alpha beta gamma delta',
    words: [
      { start: 0, end: 2, text: 'alpha' },
      { start: 2, end: 4, text: 'beta' },
      { start: 4, end: 6, text: 'gamma' },
      { start: 6, end: 8, text: 'delta' },
    ],
  };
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
  return { db, jobId: job.id, ctx };
}

const youtube = { title: 'YT title', description: 'YT description', tags: ['a', 'b'] };
const instagram = { caption: 'IG caption', hashtags: ['#one', '#two'] };

describe('createMetadataStep', () => {
  it('writes YouTube and Instagram metadata for a short job', async () => {
    const { db, jobId, ctx } = setup('short');
    const tasks: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        tasks.push(task);
        if (task === 'metadata_youtube') return youtube;
        if (task === 'metadata_instagram') return instagram;
        throw new Error(`unexpected task ${task}`);
      }),
    );
    await createMetadataStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('awaiting_metadata_review');
    expect(tasks.sort()).toEqual(['metadata_instagram', 'metadata_youtube']);
    expect(getLatestVersion(db, jobId, 'metadata', 'youtube')?.payload).toEqual(youtube);
    expect(getLatestVersion(db, jobId, 'metadata', 'instagram')?.payload).toEqual(instagram);
    expect(listVersions(db, jobId, { kind: 'metadata' })).toHaveLength(2);
    const usage = db.prepare('SELECT COUNT(*) AS n FROM usage WHERE job_id = ?').get(jobId) as { n: number };
    expect(usage.n).toBe(2);
    expect(getJob(db, jobId)!.tokenUsage).toBe(40);
  });

  it('writes only YouTube metadata for a long job', async () => {
    const { db, jobId, ctx } = setup('long');
    const tasks: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        tasks.push(task);
        if (task === 'metadata_youtube') return youtube;
        throw new Error(`unexpected task ${task}`);
      }),
    );
    await createMetadataStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('awaiting_metadata_review');
    expect(tasks).toEqual(['metadata_youtube']);
    expect(listVersions(db, jobId, { kind: 'metadata' })).toHaveLength(1);
    expect(getLatestVersion(db, jobId, 'metadata', 'instagram')).toBeNull();
  });

  it('rejects invalid metadata and leaves the job in generating_metadata', async () => {
    const { db, jobId, ctx } = setup('short');
    const stepDeps = makeDeps(
      makeLlm(({ task }) => {
        if (task === 'metadata_youtube') return { ...youtube, title: '' };
        return instagram;
      }),
    );
    await expect(createMetadataStep(stepDeps)(ctx)).rejects.toThrow();
    expect(getJob(db, jobId)!.state).toBe('generating_metadata');
    expect(listVersions(db, jobId, { kind: 'metadata' })).toHaveLength(0);
  });

  it('uses the selected clip from a multi-clip plan for metadata', async () => {
    const { db, jobId, ctx } = setup('short');
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: {
        title: '2 highlight clips',
        clips: [
          { index: 0, title: 'Clip Alpha', reason: 'a', score: 95, segments: [{ start: 0, end: 4, reason: 'a' }] },
          { index: 1, title: 'Clip Beta', reason: 'b', score: 80, segments: [{ start: 4, end: 8, reason: 'b' }] },
        ],
      },
      createdBy: 'generated',
    });
    addVersion(db, {
      jobId,
      kind: 'video',
      payload: { assetId: 'a1', clipIndex: 0, clipTitle: 'Clip Alpha' },
      createdBy: 'generated',
    });
    addVersion(db, {
      jobId,
      kind: 'video',
      payload: { assetId: 'a2', clipIndex: 1, clipTitle: 'Clip Beta' },
      createdBy: 'generated',
    });
    updateJob(db, jobId, { selectedVideoVersion: 2 });
    ctx.job = getJob(db, jobId)!;
    const prompts: string[] = [];
    const stepDeps = makeDeps(
      makeLlm(({ task, user }) => {
        prompts.push(user);
        if (task === 'metadata_youtube') return youtube;
        return instagram;
      }),
    );
    await createMetadataStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('awaiting_metadata_review');
    expect(prompts[0]).toContain('Clip Beta');
    expect(prompts[0]).toContain('gamma delta');
    expect(prompts[0]).not.toContain('alpha beta');
  });

  it('fails when no plan exists', async () => {
    const { db, jobId, ctx } = setup('short');
    db.prepare("DELETE FROM versions WHERE job_id = ? AND kind = 'plan'").run(jobId);
    const stepDeps = makeDeps(
      makeLlm(() => {
        throw new Error('must not call LLM');
      }),
    );
    await expect(createMetadataStep(stepDeps)(ctx)).rejects.toThrow();
    expect(getJob(db, jobId)!.state).toBe('generating_metadata');
  });
});
