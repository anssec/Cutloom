import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addAsset,
  addJobEvent,
  createJob,
  getJob,
  getLatestVersion,
  listAssets,
  listJobEvents,
  openDb,
  transitionJob,
} from '@video-workflow/core/db';
import type { Transcript } from '@video-workflow/core/domain';
import type { StepContext } from '../src/runner';
import { createTranscribeStep } from '../src/steps/transcribe';
import type { StepDeps } from '../src/steps/types';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const transcript: Transcript = {
  language: 'en',
  text: 'hello world',
  words: [
    { start: 0, end: 0.5, text: 'hello' },
    { start: 0.5, end: 1, text: 'world' },
  ],
};

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'vw-transcribe-'));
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
  expect(transitionJob(db, job.id, 'ingesting', 'transcribing')).toBe(true);
  const inputDir = join(dir, 'jobs', job.id, 'input');
  mkdirSync(inputDir, { recursive: true });
  const sourcePath = join(inputDir, 'source.mp4');
  writeFileSync(sourcePath, 'video');
  addAsset(db, { jobId: job.id, kind: 'source', path: sourcePath });
  const ctx: StepContext = {
    db,
    job: getJob(db, job.id)!,
    dataDir: dir,
    signal: new AbortController().signal,
    log: () => {},
  };
  return { dir, db, jobId: job.id, ctx };
}

function deps(overrides: Partial<StepDeps> = {}): StepDeps {
  return {
    probeMedia: async () => {
      throw new Error('unused');
    },
    downloadUrl: async () => {
      throw new Error('unused');
    },
    transcribeAudio: async () => {
      throw new Error('unexpected transcribe');
    },
    renderVideo: async () => {
      throw new Error('unused');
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

describe('createTranscribeStep', () => {
  it('transcribes, saves the transcript asset and advances to planning', async () => {
    const { dir, db, jobId, ctx } = setup();
    let calledWith: Parameters<StepDeps['transcribeAudio']>[0] | undefined;
    const stepDeps = deps({
      transcribeAudio: async (options) => {
        calledWith = options;
        const workDir = join(dir, 'jobs', jobId, 'audio');
        mkdirSync(workDir, { recursive: true });
        const transcriptPath = join(workDir, 'transcript.json');
        writeFileSync(transcriptPath, JSON.stringify(transcript));
        return { transcript, transcriptPath };
      },
    });
    await createTranscribeStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('planning');
    const assets = listAssets(db, jobId, 'transcript');
    expect(assets).toHaveLength(1);
    expect(assets[0].path).toBe(join(dir, 'jobs', jobId, 'audio', 'transcript.json'));
    expect(assets[0].meta).toMatchObject({ words: 2, language: 'en' });
    expect(calledWith).toMatchObject({ model: 'small', pythonBin: 'python3', scriptPath: '/app/tools/transcribe.py' });
    expect(calledWith?.cacheDir).toBe(join(dir, 'models', 'whisper'));
    expect(listJobEvents(db, jobId).some((event) => event.type === 'transcript_ready')).toBe(true);
    const captions = getLatestVersion(db, jobId, 'captions');
    expect(captions).toMatchObject({
      createdBy: 'generated',
      payload: { language: 'en', cues: [{ startSec: 0, endSec: 1, text: 'hello world' }] },
    });
  });

  it('reuses an existing valid transcript file after a restart', async () => {
    const { dir, db, jobId, ctx } = setup();
    const workDir = join(dir, 'jobs', jobId, 'audio');
    mkdirSync(workDir, { recursive: true });
    writeFileSync(join(workDir, 'transcript.json'), JSON.stringify(transcript));
    const stepDeps = deps({
      transcribeAudio: async () => {
        throw new Error('must not transcribe again');
      },
    });
    await createTranscribeStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('planning');
    expect(listAssets(db, jobId, 'transcript')).toHaveLength(1);
  });

  it('rejects a transcript with no speech and leaves the job in transcribing', async () => {
    const { dir, db, jobId, ctx } = setup();
    const empty: Transcript = { language: 'en', text: '', words: [] };
    const stepDeps = deps({
      transcribeAudio: async () => {
        const workDir = join(dir, 'jobs', jobId, 'audio');
        mkdirSync(workDir, { recursive: true });
        const transcriptPath = join(workDir, 'transcript.json');
        writeFileSync(transcriptPath, JSON.stringify(empty));
        return { transcript: empty, transcriptPath };
      },
    });
    await expect(createTranscribeStep(stepDeps)(ctx)).rejects.toThrow(/no speech/i);
    expect(getJob(db, jobId)!.state).toBe('transcribing');
    expect(listAssets(db, jobId, 'transcript')).toHaveLength(0);
  });

  it('re-transcribes when the existing transcript has no words', async () => {
    const { dir, db, jobId, ctx } = setup();
    const workDir = join(dir, 'jobs', jobId, 'audio');
    mkdirSync(workDir, { recursive: true });
    writeFileSync(join(workDir, 'transcript.json'), JSON.stringify({ language: 'en', text: '', words: [] }));
    let called = false;
    const stepDeps = deps({
      transcribeAudio: async () => {
        called = true;
        const transcriptPath = join(workDir, 'transcript.json');
        writeFileSync(transcriptPath, JSON.stringify(transcript));
        return { transcript, transcriptPath };
      },
    });
    await createTranscribeStep(stepDeps)(ctx);
    expect(called).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
  });

  it('re-transcribes when the existing transcript file is invalid', async () => {
    const { dir, db, jobId, ctx } = setup();
    const workDir = join(dir, 'jobs', jobId, 'audio');
    mkdirSync(workDir, { recursive: true });
    writeFileSync(join(workDir, 'transcript.json'), 'not json');
    let called = false;
    const stepDeps = deps({
      transcribeAudio: async () => {
        called = true;
        const transcriptPath = join(workDir, 'transcript.json');
        writeFileSync(transcriptPath, JSON.stringify(transcript));
        return { transcript, transcriptPath };
      },
    });
    await createTranscribeStep(stepDeps)(ctx);
    expect(called).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
    // Keep the database helper import meaningful for future assertions.
    expect(addJobEvent).toBeTypeOf('function');
  });
});
