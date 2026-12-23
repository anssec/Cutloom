import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addAsset,
  addVersion,
  createJob,
  getJob,
  getLatestVersion,
  listAssets,
  listVersions,
  openDb,
  transitionJob,
} from '@video-workflow/core/db';
import type { Transcript } from '@video-workflow/core/domain';
import type { StepContext } from '../src/runner';
import { createRenderStep } from '../src/steps/render';
import type { StepDeps } from '../src/steps/types';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const transcript: Transcript = {
  language: 'en',
  text: 'alpha beta',
  words: [
    { start: 0, end: 2, text: 'alpha' },
    { start: 2, end: 4, text: 'beta' },
  ],
};

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'vw-render-step-'));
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
  for (const [from, to] of [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
  ] as const) {
    expect(transitionJob(db, job.id, from, to)).toBe(true);
  }
  const sourcePath = join(dir, 'source.mp4');
  writeFileSync(sourcePath, 'video');
  addAsset(db, {
    jobId: job.id,
    kind: 'source',
    path: sourcePath,
    meta: { durationSec: 60, width: 1280, height: 720, fps: 30, hasVideo: true, hasAudio: true },
  });
  const transcriptPath = join(dir, 'transcript.json');
  writeFileSync(transcriptPath, JSON.stringify(transcript));
  addAsset(db, { jobId: job.id, kind: 'transcript', path: transcriptPath });
  addVersion(db, {
    jobId: job.id,
    kind: 'plan',
    payload: {
      title: 'My title',
      hookText: 'Hook',
      segments: [
        { start: 0, end: 2, reason: 'a' },
        { start: 2, end: 4, reason: 'b' },
      ],
    },
    createdBy: 'generated',
  });
  const ctx: StepContext = {
    db,
    job: getJob(db, job.id)!,
    dataDir: dir,
    signal: new AbortController().signal,
    log: () => {},
  };
  return { dir, db, jobId: job.id, ctx, sourcePath };
}

function makeDeps(overrides: Partial<StepDeps> = {}): StepDeps {
  return {
    probeMedia: async () => ({
      durationSec: 4,
      width: 720,
      height: 1280,
      fps: 30,
      hasVideo: true,
      hasAudio: true,
    }),
    downloadUrl: async () => {
      throw new Error('unused');
    },
    transcribeAudio: async () => {
      throw new Error('unused');
    },
    renderVideo: async (request) => {
      mkdirSync(dirname(request.outputPath), { recursive: true });
      writeFileSync(request.outputPath, 'rendered');
      const captionsPath = join(request.workDir, 'captions.ass');
      mkdirSync(request.workDir, { recursive: true });
      writeFileSync(captionsPath, 'captions');
      return { outputPath: request.outputPath, durationSec: 4, captionsPath };
    },
    llm: {
      async completeJson() {
        throw new Error('unused');
      },
    },
    config: { whisperModel: 'small', whisperPython: 'python3', transcribeScript: '/app/tools/transcribe.py' },
    ...overrides,
  };
}

describe('createRenderStep', () => {
  it('renders version 1, saves assets and the version, and advances to video review', async () => {
    const { dir, db, jobId, ctx } = setup();
    const calls: Array<{ format: string; segments: number; outputPath: string }> = [];
    const stepDeps = makeDeps({
      renderVideo: async (request) => {
        calls.push({ format: request.format, segments: request.segments.length, outputPath: request.outputPath });
        mkdirSync(dirname(request.outputPath), { recursive: true });
        writeFileSync(request.outputPath, 'rendered');
        mkdirSync(request.workDir, { recursive: true });
        const captionsPath = join(request.workDir, 'captions.ass');
        writeFileSync(captionsPath, 'captions');
        return { outputPath: request.outputPath, durationSec: 4, captionsPath };
      },
    });
    await createRenderStep(stepDeps)(ctx);
    expect(getJob(db, jobId)).toMatchObject({ state: 'awaiting_video_review', currentVideoVersion: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ format: 'short', segments: 2 });
    expect(calls[0].outputPath).toBe(join(dir, 'jobs', jobId, 'render', 'video-v1.mp4'));
    const versions = listVersions(db, jobId, { kind: 'video' });
    expect(versions).toHaveLength(1);
    expect(versions[0].number).toBe(1);
    const payload = versions[0].payload as { assetId: string; durationSec: number; format: string; resolution: string };
    expect(payload).toMatchObject({ durationSec: 4, format: 'short', resolution: '1080p' });
    const assets = listAssets(db, jobId, 'render');
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(payload.assetId);
    expect(existsSync(assets[0].path)).toBe(true);
  });

  it('renders every highlight in a multi-clip plan as its own version', async () => {
    const { db, jobId, ctx } = setup();
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: {
        title: '2 highlight clips',
        clips: [
          { index: 0, title: 'Opening hook', reason: 'strong start', score: 95, segments: [{ start: 0, end: 2, reason: 'a' }] },
          { index: 1, title: 'Second story', reason: 'story', score: 80, segments: [{ start: 2, end: 4, reason: 'b' }] },
        ],
      },
      createdBy: 'generated',
    });
    const stepDeps = makeDeps();
    await createRenderStep(stepDeps)(ctx);
    expect(getJob(db, jobId)).toMatchObject({ state: 'awaiting_video_review', currentVideoVersion: 2 });
    const videoVersions = listVersions(db, jobId, { kind: 'video' });
    expect(videoVersions.map((version) => version.number)).toEqual([1, 2]);
    expect(videoVersions.map((version) => (version.payload as { clipTitle: string }).clipTitle)).toEqual([
      'Opening hook',
      'Second story',
    ]);
    expect((videoVersions[0].payload as { multiClip: boolean }).multiClip).toBe(true);
    expect(listAssets(db, jobId, 'render')).toHaveLength(2);
  });

  it('creates version 2 after the job returns to rendering', async () => {
    const { db, jobId, ctx } = setup();
    const step = createRenderStep(makeDeps());
    await step(ctx);
    expect(transitionJob(db, jobId, 'awaiting_video_review', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'rendering')).toBe(true);
    const ctx2: StepContext = { ...ctx, job: getJob(db, jobId)! };
    await step(ctx2);
    const versions = listVersions(db, jobId, { kind: 'video' });
    expect(versions.map((version) => version.number)).toEqual([1, 2]);
    expect(getJob(db, jobId)).toMatchObject({ state: 'awaiting_video_review', currentVideoVersion: 2 });
    expect(getLatestVersion(db, jobId, 'video')?.number).toBe(2);
  });
});
