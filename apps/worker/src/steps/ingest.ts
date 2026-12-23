import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { addAsset, addJobEvent, listAssets, transitionJob } from '@video-workflow/core/db';
import type { StepHandler } from '../runner';
import type { StepDeps } from './types';

function findSourceFile(dir: string): string | null {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir)) {
    if (!entry.startsWith('source')) continue;
    if (entry.endsWith('.part') || entry.endsWith('.ytdl')) continue;
    const full = path.join(dir, entry);
    if (existsSync(full)) return full;
  }
  return null;
}

export function createIngestStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job } = ctx;
    const jobDir = path.join(ctx.dataDir, 'jobs', job.id);
    const inputDir = path.join(jobDir, 'input');
    mkdirSync(inputDir, { recursive: true });

    const existingSource = listAssets(ctx.db, job.id, 'source').at(-1);
    let sourcePath = existingSource?.path ?? findSourceFile(inputDir);

    if (!sourcePath) {
      if ('url' in job.input) {
        sourcePath = await deps.downloadUrl(job.input.url, inputDir, { signal: ctx.signal });
      } else if ('uploadId' in job.input) {
        const uploadPath = path.join(ctx.dataDir, 'uploads', job.input.uploadId);
        if (!existsSync(uploadPath)) throw new Error('upload_not_found');
        let fileName = job.input.fileName;
        const sidecarPath = `${uploadPath}.json`;
        if (existsSync(sidecarPath)) {
          try {
            const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8')) as { fileName?: string };
            if (typeof sidecar.fileName === 'string' && sidecar.fileName) fileName = sidecar.fileName;
          } catch {
            // Fall back to the file name recorded on the job.
          }
        }
        const extMatch = /\.[A-Za-z0-9]{1,8}$/.exec(fileName);
        const target = path.join(inputDir, `source${extMatch ? extMatch[0] : ''}`);
        renameSync(uploadPath, target);
        rmSync(sidecarPath, { force: true });
        sourcePath = target;
      } else if ('topic' in job.input) {
        throw new Error('topic mode is not available');
      } else {
        throw new Error('invalid job input');
      }
    }

    const info = await deps.probeMedia(sourcePath);
    if (!info.hasVideo) throw new Error('source has no video stream');
    if (!info.hasAudio) throw new Error('source has no audio track');

    if (!existingSource) {
      addAsset(ctx.db, { jobId: job.id, kind: 'source', path: sourcePath, meta: info });
    }
    addJobEvent(
      ctx.db,
      job.id,
      'source_ready',
      `Source ready (${info.width}x${info.height}, ${info.durationSec.toFixed(1)}s).`,
    );
    transitionJob(ctx.db, job.id, 'ingesting', 'transcribing');
  };
}
