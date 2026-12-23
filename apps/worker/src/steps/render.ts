import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import {
  addAsset,
  addJobEvent,
  addVersion,
  getLatestVersion,
  listAssets,
  transitionJob,
  updateJob,
} from '@video-workflow/core/db';
import { captionTrackSchema, clipsFromPlan, transcriptSchema } from '@video-workflow/core/domain';
import type { StepHandler } from '../runner';
import type { StepDeps } from './types';
import { renderTopicJob } from './topicVideo';

export function createRenderStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job, db } = ctx;
    if (job.mode === 'topic') {
      await renderTopicJob(ctx, deps);
      return;
    }
    const planVersion = getLatestVersion(db, job.id, 'plan');
    if (!planVersion) throw new Error('edit plan not found');
    const clips = clipsFromPlan(planVersion.payload);

    const transcriptAsset = listAssets(db, job.id, 'transcript').at(-1);
    if (!transcriptAsset) throw new Error('transcript asset not found');
    if (!existsSync(transcriptAsset.path)) throw new Error('transcript file not found');
    const transcript = transcriptSchema.parse(JSON.parse(readFileSync(transcriptAsset.path, 'utf8')));

    const source = listAssets(db, job.id, 'source').at(-1);
    if (!source) throw new Error('source asset not found');

    const latestVideo = getLatestVersion(db, job.id, 'video');
    const baseNumber = latestVideo?.number ?? 0;
    const renderDir = path.join(ctx.dataDir, 'jobs', job.id, 'render');
    mkdirSync(renderDir, { recursive: true });
    const multiClip = clips.length > 1;
    const maxAttempts = 5;
    let renderedClips: Array<{ clip: (typeof clips)[number]; result: Awaited<ReturnType<StepDeps['renderVideo']>> }> = [];

    // If captions are edited while a render is running, redo the pass on the same output files
    // so the finished videos carry the latest spellings.
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const captionVersion = getLatestVersion(db, job.id, 'captions');
      const captionTrack = captionVersion ? captionTrackSchema.safeParse(captionVersion.payload) : null;
      const captions = captionTrack?.success ? captionTrack.data.cues : undefined;
      const usedCaptionNumber = captionVersion?.number ?? 0;
      const passResults: typeof renderedClips = [];

      for (let index = 0; index < clips.length; index++) {
        const clip = clips[index];
        const number = baseNumber + index + 1;
        const workDir = path.join(renderDir, `work-v${number}`);
        const outputPath = path.join(renderDir, `video-v${number}.mp4`);
        const result = await deps.renderVideo({
          sourcePath: source.path,
          segments: clip.segments,
          words: transcript.words,
          language: transcript.language,
          ...(captions ? { captions } : {}),
          format: job.format,
          aspectStrategy: 'crop',
          resolution: '1080p',
          outputPath,
          workDir,
          signal: ctx.signal,
        });
        passResults.push({ clip, result });
      }

      renderedClips = passResults;
      const latestCaptionNumber = getLatestVersion(db, job.id, 'captions')?.number ?? 0;
      if (latestCaptionNumber <= usedCaptionNumber) break;
      addJobEvent(
        db,
        job.id,
        'captions_changed_during_render',
        'Caption edits arrived during rendering; updating the video.',
      );
    }

    let nextNumber = baseNumber;
    for (const { clip, result } of renderedClips) {
      nextNumber += 1;
      const info = await deps.probeMedia(result.outputPath);
      if (!info.hasVideo) throw new Error('rendered video has no video stream');
      const durationSec = info.durationSec || result.durationSec;

      const asset = addAsset(db, {
        jobId: job.id,
        kind: 'render',
        path: result.outputPath,
        meta: { durationSec, version: nextNumber, clipIndex: clip.index, clipTitle: clip.title },
      });
      addVersion(db, {
        jobId: job.id,
        kind: 'video',
        number: nextNumber,
        payload: {
          assetId: asset.id,
          durationSec,
          format: job.format,
          resolution: '1080p',
          clipIndex: clip.index,
          clipTitle: clip.title,
          ...(clip.hookText ? { hookText: clip.hookText } : {}),
          reason: clip.reason,
          score: clip.score,
          planVersion: planVersion.number,
          multiClip,
        },
        createdBy: 'generated',
      });
      updateJob(db, job.id, { currentVideoVersion: nextNumber });
    }

    addJobEvent(
      db,
      job.id,
      'video_ready',
      multiClip
        ? `${clips.length} highlight clips ready for review.`
        : `Video version ${nextNumber} ready for review.`,
    );
    transitionJob(db, job.id, 'rendering', 'awaiting_video_review');
  };
}
