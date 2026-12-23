import { existsSync, readFileSync } from 'node:fs';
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
import {
  captionTrackSchema,
  containsDevanagari,
  humanizeDeep,
  topicScriptSchema,
  topicVisualPointsSchema,
  transcriptSchema,
  type TopicScript,
} from '@video-workflow/core/domain';
import { buildTopicVisualPointsPrompt } from '@video-workflow/core/prompts';
import type { StepContext, StepHandler } from '../runner';
import { recordLlmUsage } from './shared';
import type { StepDeps } from './types';

function scenesNeedEnglishPoints(script: TopicScript): boolean {
  return script.scenes.some((scene) => {
    const points = scene.keyPoints;
    return points === undefined || points.some((point) => containsDevanagari(point));
  });
}

export async function renderTopicJob(ctx: StepContext, deps: StepDeps): Promise<void> {
  if (!deps.renderTopicVideo) throw new Error('Topic video renderer is not configured');
  const { job, db } = ctx;
  const scriptVersion = getLatestVersion(db, job.id, 'script');
  if (!scriptVersion) throw new Error('script not found');
  let script = topicScriptSchema.parse(scriptVersion.payload);

  // Older scripts only have narration + headline. Ask the model for short English
  // bullet points (visual only) instead of reusing narration sentences as subtitles.
  if (scenesNeedEnglishPoints(script)) {
    try {
      const inputLanguage = (job.input as { language?: 'en' | 'hi' }).language;
      const prompt = buildTopicVisualPointsPrompt({ script, language: inputLanguage === 'hi' ? 'hi' : 'en' });
      const completion = await deps.llm.completeJson({
        task: 'topic_visual_points',
        ...prompt,
        schema: topicVisualPointsSchema,
        temperature: 0.5,
        signal: ctx.signal,
      });
      const parsed = topicVisualPointsSchema.parse(completion.data);
      recordLlmUsage(db, job.id, 'topic_visual_points', completion.usage, { provider: completion.provider, model: completion.model });
      if (parsed.scenes.length === script.scenes.length) {
        let usedPoints = 0;
        const enriched: TopicScript = {
          ...script,
          scenes: script.scenes.map((scene, index) => {
            const next = parsed.scenes[index];
            const points = next.keyPoints
              .map((point) => point.trim())
              .filter((point) => point.length > 0 && !containsDevanagari(point))
              .slice(0, 4);
            if (points.length > 0) usedPoints += 1;
            const statValid =
              next.stat &&
              next.stat.value.trim().length > 0 &&
              next.stat.label.trim().length > 0 &&
              !containsDevanagari(next.stat.value) &&
              !containsDevanagari(next.stat.label);
            return {
              ...scene,
              keyPoints: points,
              ...(statValid
                ? { stat: { value: next.stat!.value.trim(), label: next.stat!.label.trim() } }
                : {}),
            };
          }),
        };
        if (usedPoints > 0) {
          script = humanizeDeep(enriched);
          addVersion(db, {
            jobId: job.id,
            kind: 'script',
            payload: script,
            createdBy: 'generated',
            feedback: 'English on-screen points added for motion graphics.',
          });
          addJobEvent(
            db,
            job.id,
            'script_visual_points_ready',
            'English on-screen points added for the motion graphics.',
          );
          ctx.log(`added English point cards for ${usedPoints}/${script.scenes.length} scenes`);
        }
      } else {
        ctx.log(
          `visual points returned ${parsed.scenes.length} scenes, expected ${script.scenes.length}; keeping the original script`,
        );
      }
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      ctx.log(
        `could not add English visual points (rendering without point cards): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  const planVersion = getLatestVersion(db, job.id, 'plan');
  const voiceoverAsset = listAssets(db, job.id, 'voiceover').at(-1);
  if (!voiceoverAsset) throw new Error('voiceover asset not found');
  if (!existsSync(voiceoverAsset.path)) throw new Error('voiceover file not found');
  const transcriptAsset = listAssets(db, job.id, 'transcript').at(-1);
  if (!transcriptAsset) throw new Error('transcript asset not found');
  if (!existsSync(transcriptAsset.path)) throw new Error('transcript file not found');
  const transcript = transcriptSchema.parse(JSON.parse(readFileSync(transcriptAsset.path, 'utf8')));

  const latestVideo = getLatestVersion(db, job.id, 'video');
  let nextNumber = (latestVideo?.number ?? 0) + 1;
  const renderDir = path.join(ctx.dataDir, 'jobs', job.id, 'render');
  const maxAttempts = 5;
  let rendered = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const captionVersion = getLatestVersion(db, job.id, 'captions');
    const captionTrack = captionVersion ? captionTrackSchema.parse(captionVersion.payload) : null;
    const usedCaptionNumber = captionVersion?.number ?? 0;
    const workDir = path.join(renderDir, `work-v${nextNumber}`);
    const outputPath = path.join(renderDir, `video-v${nextNumber}.mp4`);

    const topic = (job.input as { topic?: string }).topic?.trim();
    const visualStyle = (job.input as { visualStyle?: 'stock' | 'animated' }).visualStyle;
    const animatedStyle = (job.input as { animatedStyle?: string }).animatedStyle;
    const result = await deps.renderTopicVideo({
      script,
      voiceoverPath: voiceoverAsset.path,
      transcript,
      ...(captionTrack ? { captions: captionTrack.cues } : {}),
      ...(topic ? { topic } : {}),
      ...(visualStyle === 'animated' ? { renderer: 'animated' as const } : {}),
      ...(animatedStyle ? { animatedStyle: animatedStyle as never } : {}),
      format: job.format,
      outputPath,
      workDir,
      dataDir: ctx.dataDir,
      signal: ctx.signal,
    });
    const info = await deps.probeMedia(result.outputPath);
    if (!info.hasVideo) throw new Error('rendered video has no video stream');
    const durationSec = info.durationSec || result.durationSec;

    const stockCredits = result.stockCredits ?? [];
    if (stockCredits.length > 0) {
      addJobEvent(
        db,
        job.id,
        'stock_images_used',
        `Stock photos used (add credits to the description): ${stockCredits.join('; ')}`,
      );
    }

    const asset = addAsset(db, {
      jobId: job.id,
      kind: 'render',
      path: result.outputPath,
      meta: { durationSec, version: nextNumber, topic: true, ...(stockCredits.length > 0 ? { stockCredits } : {}) },
    });
    addVersion(db, {
      jobId: job.id,
      kind: 'video',
      number: nextNumber,
      payload: {
        assetId: asset.id,
        durationSec,
        format: job.format,
        resolution: job.format === 'short' ? '1080x1920' : '1920x1080',
        clipIndex: 0,
        clipTitle: script.title,
        hookText: script.hook,
        reason: 'topic explainer',
        score: 100,
        planVersion: planVersion?.number ?? 0,
        multiClip: false,
        topic: true,
      },
      createdBy: 'generated',
    });
    updateJob(db, job.id, { currentVideoVersion: nextNumber });
    rendered = true;
    nextNumber += 1;

    const latestCaptionNumber = getLatestVersion(db, job.id, 'captions')?.number ?? 0;
    if (latestCaptionNumber <= usedCaptionNumber) break;
    ctx.log(
      `captions changed during render (v${usedCaptionNumber} -> v${latestCaptionNumber}); rendering again`,
    );
    addJobEvent(
      db,
      job.id,
      'captions_changed_during_render',
      'Caption edits arrived during rendering; updating the video.',
    );
  }

  if (!rendered) throw new Error('topic video render did not run');
  addJobEvent(db, job.id, 'video_ready', `Video version ${nextNumber - 1} ready for review.`);
  transitionJob(db, job.id, 'rendering', 'awaiting_video_review');
}

export function createTopicRenderStep(deps: StepDeps): StepHandler {
  return async (ctx) => renderTopicJob(ctx, deps);
}
