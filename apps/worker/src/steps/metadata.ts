import { existsSync, readFileSync } from 'node:fs';
import {
  addJobEvent,
  addVersion,
  getLatestFeedback,
  getLatestVersion,
  listAssets,
  listVersions,
  transitionJob,
} from '@video-workflow/core/db';
import {
  clipsFromPlan,
  humanizeDeep,
  instagramMetadataSchema,
  transcriptSchema,
  transcriptTextForSegments,
  youtubeMetadataSchema,
} from '@video-workflow/core/domain';
import { buildMetadataPrompt } from '@video-workflow/core/prompts';
import type { StepHandler } from '../runner';
import { recordLlmUsage } from './shared';
import type { StepDeps } from './types';

type MetadataTarget = 'youtube' | 'instagram';

export function createMetadataStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job, db } = ctx;
    const planVersion = getLatestVersion(db, job.id, 'plan');
    if (!planVersion) throw new Error('edit plan not found');
    const clips = clipsFromPlan(planVersion.payload);
    const videoVersions = listVersions(db, job.id, { kind: 'video' });
    const selectedNumber = job.selectedVideoVersion ?? job.currentVideoVersion;
    const selectedVideo =
      videoVersions.find((version) => version.number === selectedNumber) ?? videoVersions.at(-1) ?? null;
    const selectedVideoPayload = (selectedVideo?.payload ?? null) as { clipIndex?: unknown } | null;
    const selectedClipIndex =
      typeof selectedVideoPayload?.clipIndex === 'number' ? selectedVideoPayload.clipIndex : 0;
    const clip = clips.find((candidate) => candidate.index === selectedClipIndex) ?? clips[0];
    if (!clip) throw new Error('no clips found in plan');

    const transcriptAsset = listAssets(db, job.id, 'transcript').at(-1);
    if (!transcriptAsset) throw new Error('transcript asset not found');
    if (!existsSync(transcriptAsset.path)) throw new Error('transcript file not found');
    const transcript = transcriptSchema.parse(JSON.parse(readFileSync(transcriptAsset.path, 'utf8')));
    const selectedText = transcriptTextForSegments(transcript.words, clip.segments) || transcript.text;

    const targets: MetadataTarget[] = job.format === 'short' ? ['youtube', 'instagram'] : ['youtube'];
    const fb = getLatestFeedback(db, job.id, 'metadata');
    const feedback = fb?.text?.trim() ? fb.text : undefined;

    for (const target of targets) {
      const previous = getLatestVersion(db, job.id, 'metadata', target);
      const prompt = buildMetadataPrompt({
        platform: target,
        format: job.format,
        planTitle: clip.title,
        selectedText,
        feedback,
        regenerate: fb?.action === 'regenerate',
        ...(previous ? { previous: previous.payload } : {}),
      });
      let metadata: unknown;
      if (target === 'youtube') {
        const completion = await deps.llm.completeJson({
          task: 'metadata_youtube',
          ...prompt,
          schema: youtubeMetadataSchema,
          temperature: 0.6,
          signal: ctx.signal,
        });
        metadata = humanizeDeep(youtubeMetadataSchema.parse(completion.data));
        recordLlmUsage(db, job.id, 'metadata_youtube', completion.usage, { provider: completion.provider, model: completion.model });
      } else {
        const completion = await deps.llm.completeJson({
          task: 'metadata_instagram',
          ...prompt,
          schema: instagramMetadataSchema,
          temperature: 0.6,
          signal: ctx.signal,
        });
        metadata = humanizeDeep(instagramMetadataSchema.parse(completion.data));
        recordLlmUsage(db, job.id, 'metadata_instagram', completion.usage, { provider: completion.provider, model: completion.model });
      }
      addVersion(db, {
        jobId: job.id,
        kind: 'metadata',
        target,
        payload: metadata,
        createdBy: 'generated',
        ...(fb?.text ? { feedback: fb.text } : {}),
      });
    }

    addJobEvent(db, job.id, 'metadata_ready', 'Title and description ready for review.');
    transitionJob(db, job.id, 'generating_metadata', 'awaiting_metadata_review');
  };
}
