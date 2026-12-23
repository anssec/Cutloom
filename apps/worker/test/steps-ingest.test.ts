import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addJobEvent, createJob, getJob, listAssets, listJobEvents, openDb, transitionJob } from '@video-workflow/core/db';
import type { JobInput } from '@video-workflow/core/domain';
import type { StepContext } from '../src/runner';
import { createIngestStep } from '../src/steps/ingest';
import type { StepDeps } from '../src/steps/types';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function setup(input: JobInput, mode: 'url' | 'upload') {
  const dir = mkdtempSync(join(tmpdir(), 'vw-ingest-'));
  dirs.push(dir);
  process.env.DATA_DIR = dir;
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, { mode, format: 'short', targetDurationSec: 60, input });
  const ctx: StepContext = {
    db,
    job: getJob(db, job.id)!,
    dataDir: dir,
    signal: new AbortController().signal,
    log: () => {},
  };
  return { dir, db, jobId: job.id, ctx };
}

const videoAudio = {
  durationSec: 12,
  width: 1280,
  height: 720,
  fps: 30,
  hasVideo: true,
  hasAudio: true,
};

function deps(overrides: Partial<StepDeps> = {}): StepDeps {
  const llm: StepDeps['llm'] = {
    async completeJson() {
      throw new Error('unused');
    },
  };
  return {
    probeMedia: async () => videoAudio,
    downloadUrl: async () => {
      throw new Error('unexpected download');
    },
    transcribeAudio: async () => {
      throw new Error('unexpected transcribe');
    },
    renderVideo: async () => {
      throw new Error('unused');
    },
    llm,
    config: { whisperModel: 'small', whisperPython: 'python3', transcribeScript: '/app/tools/transcribe.py' },
    ...overrides,
  };
}

describe('createIngestStep', () => {
  it('downloads a URL job, probes it and advances to transcribing', async () => {
    const { dir, db, jobId, ctx } = setup({ url: 'https://www.youtube.com/watch?v=abc' }, 'url');
    let downloaderCalled = false;
    const stepDeps = deps({
      downloadUrl: async (url, destDir) => {
        downloaderCalled = true;
        expect(url).toBe('https://www.youtube.com/watch?v=abc');
        mkdirSync(destDir, { recursive: true });
        const file = join(destDir, 'source.mp4');
        writeFileSync(file, 'video');
        return file;
      },
    });
    await createIngestStep(stepDeps)(ctx);
    expect(downloaderCalled).toBe(true);
    const job = getJob(db, jobId)!;
    expect(job.state).toBe('transcribing');
    const assets = listAssets(db, jobId, 'source');
    expect(assets).toHaveLength(1);
    expect(assets[0].path.endsWith('source.mp4')).toBe(true);
    expect(assets[0].meta).toMatchObject({ hasAudio: true, durationSec: 12 });
    expect(existsSync(assets[0].path)).toBe(true);
    expect(listJobEvents(db, jobId).some((event) => event.type === 'source_ready')).toBe(true);
    expect(assets[0].path.startsWith(join(dir, 'jobs', jobId, 'input'))).toBe(true);
  });

  it('moves an uploaded file into the job input folder', async () => {
    const { db, jobId, ctx } = setup({ uploadId: 'upload-1', fileName: 'clip.mov' }, 'upload');
    const uploads = join(process.env.DATA_DIR!, 'uploads');
    mkdirSync(uploads, { recursive: true });
    writeFileSync(join(uploads, 'upload-1'), 'uploaded-bytes');
    writeFileSync(
      join(uploads, 'upload-1.json'),
      JSON.stringify({ id: 'upload-1', fileName: 'clip.mov', size: 14, contentType: 'video/quicktime', createdAt: new Date().toISOString() }),
    );
    await createIngestStep(deps())(ctx);
    const target = join(process.env.DATA_DIR!, 'jobs', jobId, 'input', 'source.mov');
    expect(existsSync(target)).toBe(true);
    expect(existsSync(join(uploads, 'upload-1'))).toBe(false);
    expect(getJob(db, jobId)!.state).toBe('transcribing');
  });

  it('fails clearly when the source has no audio track', async () => {
    const { db, jobId, ctx } = setup({ url: 'https://example.com/video.mp4' }, 'url');
    const stepDeps = deps({
      probeMedia: async () => ({ ...videoAudio, hasAudio: false }),
      downloadUrl: async (_url, destDir) => {
        mkdirSync(destDir, { recursive: true });
        const file = join(destDir, 'source.mp4');
        writeFileSync(file, 'video');
        return file;
      },
    });
    await expect(createIngestStep(stepDeps)(ctx)).rejects.toThrow(/audio/i);
    expect(getJob(db, jobId)!.state).toBe('ingesting');
    expect(listAssets(db, jobId, 'source')).toHaveLength(0);
  });

  it('reuses an existing downloaded source after a restart', async () => {
    const { dir, db, jobId, ctx } = setup({ url: 'https://example.com/video.mp4' }, 'url');
    const inputDir = join(dir, 'jobs', jobId, 'input');
    mkdirSync(inputDir, { recursive: true });
    const file = join(inputDir, 'source.mp4');
    writeFileSync(file, 'existing');
    const stepDeps = deps({
      downloadUrl: async () => {
        throw new Error('must not download again');
      },
    });
    await createIngestStep(stepDeps)(ctx);
    expect(getJob(db, jobId)!.state).toBe('transcribing');
    expect(listAssets(db, jobId, 'source')).toHaveLength(1);
  });

  it('rejects a missing upload file without changing state', async () => {
    const { db, jobId, ctx } = setup({ uploadId: 'missing-upload', fileName: 'clip.mp4' }, 'upload');
    const uploads = join(process.env.DATA_DIR!, 'uploads');
    mkdirSync(uploads, { recursive: true });
    await expect(createIngestStep(deps())(ctx)).rejects.toThrow(/upload_not_found/);
    expect(getJob(db, jobId)!.state).toBe('ingesting');
    expect(readdirSync(uploads)).toEqual([]);
  });
});
