import { existsSync, readFileSync } from 'node:fs';
import {
  addJobEvent,
  addVersion,
  getLatestFeedback,
  getLatestVersion,
  listAssets,
  transitionJob,
} from '@video-workflow/core/db';
import {
  candidateSegmentsSchema,
  clipsFromPlan,
  NoUsableSegmentsError,
  normalizeEditPlan,
  planHeaderSchema,
  selectCandidateSegments,
  selectHighlightClips,
  splitTranscriptWindows,
  transcriptSchema,
  transcriptTextForSegments,
  transcriptToLines,
  containsDevanagari,
  humanizeDeep,
  subtopicSchema,
  tightenSegments,
  topicScriptSchema,
  topicScriptProofreadSchema,
  applyScriptPatches,
  type ClipPlan,
  type EditSegment,
  type TopicScript,
} from '@video-workflow/core/domain';
import {
  buildCandidateSegmentsPrompt,
  buildPlanHeaderPrompt,
  buildTopicScriptPrompt,
  buildTopicScriptProofreadPrompt,
} from '@video-workflow/core/prompts';
import type { StepHandler } from '../runner';
import { recordLlmUsage } from './shared';
import type { StepDeps } from './types';

const MAX_TRANSCRIPT_CHARS = 30000;
const TRANSCRIPT_OVERLAP_SEC = 20;

async function planTopicScript(ctx: Parameters<StepHandler>[0], deps: StepDeps): Promise<void> {
  const { job, db } = ctx;
  const topic = (job.input as { topic?: string }).topic?.trim();
  if (!topic) throw new Error('topic is missing');
  const selection = getLatestVersion(db, job.id, 'subtopic_selection');
  if (!selection) throw new Error('subtopic selection not found');
  const subtopic = subtopicSchema.parse(selection.payload);
  const fb = getLatestFeedback(db, job.id, 'script');
  const feedback = fb?.text?.trim() ? fb.text : undefined;
  const previousVersion = getLatestVersion(db, job.id, 'script');
  const previousParsed = previousVersion ? topicScriptSchema.safeParse(previousVersion.payload) : null;
  const requestedLanguage = (job.input as { language?: 'en' | 'hi' }).language;
  const language: 'en' | 'hi' =
    requestedLanguage === 'hi' || requestedLanguage === 'en'
      ? requestedLanguage
      : containsDevanagari(topic) || containsDevanagari(subtopic.title) || containsDevanagari(subtopic.angle)
        ? 'hi'
        : 'en';
  let previousScript: TopicScript | undefined;
  if (previousParsed?.success) {
    const { review: _review, ...rest } = previousParsed.data;
    previousScript = rest;
  }
  const prompt = buildTopicScriptPrompt({
    topic,
    subtopic,
    format: job.format,
    targetDurationSec: job.targetDurationSec,
    language,
    feedback,
    ...(previousScript ? { previousScript } : {}),
    regenerate: fb?.action === 'regenerate',
  });
  const completion = await deps.llm.completeJson({
    task: 'topic_script',
    ...prompt,
    schema: topicScriptSchema,
    temperature: 0.7,
    signal: ctx.signal,
  });
  const script = humanizeDeep(topicScriptSchema.parse(completion.data));
  recordLlmUsage(db, job.id, 'topic_script', completion.usage, { provider: completion.provider, model: completion.model });

  // Proofread spelling, grammar and meaning before the creator reviews the script.
  let scriptToStore: TopicScript = script;
  const shouldProofread = (job.input as { proofread?: boolean }).proofread !== false;
  try {
    if (!shouldProofread) throw new Error('proofread disabled');
    const proofPrompt = buildTopicScriptProofreadPrompt({
      script,
      language,
      format: job.format,
    });
    const proofCompletion = await deps.llm.completeJson({
      task: 'topic_script_proofread',
      ...proofPrompt,
      schema: topicScriptProofreadSchema,
      temperature: 0.2,
      signal: ctx.signal,
    });
    const proof = topicScriptProofreadSchema.parse(proofCompletion.data);
    recordLlmUsage(db, job.id, 'topic_script_proofread', proofCompletion.usage, { provider: proofCompletion.provider, model: proofCompletion.model });
    const patched = applyScriptPatches(script, proof.patches);
    if (patched) {
      scriptToStore = humanizeDeep({ ...patched, review: proof.review });
      const fixes = proof.review.corrections;
      addJobEvent(
        db,
        job.id,
        'script_proofread',
        `Proofread: ${proof.review.summary}${fixes.length > 0 ? ` Fixes: ${fixes.join('; ')}` : ' No spelling or meaning fixes were needed.'}`,
      );
    } else {
      ctx.log('proofread returned patches that could not be applied; keeping the original script');
    }
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    if (shouldProofread) {
      ctx.log(
        `proofread failed (keeping the original script): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  addVersion(db, {
    jobId: job.id,
    kind: 'script',
    payload: scriptToStore,
    createdBy: 'generated',
    ...(fb?.text ? { feedback: fb.text } : {}),
  });
  addJobEvent(db, job.id, 'script_ready', `Script ready: ${scriptToStore.title}`);
  transitionJob(db, job.id, 'planning', 'awaiting_script_approval');
}

export function createPlanStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job, db } = ctx;
    if (job.mode === 'topic') {
      await planTopicScript(ctx, deps);
      return;
    }
    const source = listAssets(db, job.id, 'source').at(-1);
    if (!source) throw new Error('source asset not found');
    const sourceMeta = source.meta as { durationSec?: number } | null;
    const sourceDurationSec = Number(sourceMeta?.durationSec ?? 0);
    if (!Number.isFinite(sourceDurationSec) || sourceDurationSec <= 0) {
      throw new Error('source duration is missing');
    }

    const transcriptAsset = listAssets(db, job.id, 'transcript').at(-1);
    if (!transcriptAsset) throw new Error('transcript asset not found');
    if (!existsSync(transcriptAsset.path)) throw new Error('transcript file not found');
    const transcript = transcriptSchema.parse(JSON.parse(readFileSync(transcriptAsset.path, 'utf8')));

    const lines = transcriptToLines(transcript);
    if (lines.length === 0) throw new Error('transcript is empty');
    const windows = splitTranscriptWindows(lines, MAX_TRANSCRIPT_CHARS, TRANSCRIPT_OVERLAP_SEC);

    const fb = getLatestFeedback(db, job.id, 'video');
    const feedback = fb?.text?.trim() ? fb.text : undefined;
    const regenerate = fb?.action === 'regenerate';
    const previousVersion = getLatestVersion(db, job.id, 'plan');
    let previousClips: ClipPlan[] = [];
    if (previousVersion) {
      try {
        previousClips = clipsFromPlan(previousVersion.payload);
      } catch {
        previousClips = [];
      }
    }
    const previousPlan = previousClips.length === 1 ? previousClips[0] : null;
    const previousSegments = previousClips.length > 0 ? previousClips.flatMap((clip) => clip.segments) : undefined;

    const configuredClipCount = Number(process.env.SHORT_CLIP_COUNT ?? 3);
    const requestedClipCount =
      Number.isInteger(configuredClipCount) && configuredClipCount >= 1 && configuredClipCount <= 5
        ? configuredClipCount
        : 3;
    const maxClips = Math.min(requestedClipCount, Math.max(1, Math.floor(sourceDurationSec / 10)));
    const multiClip =
      job.format === 'short' &&
      requestedClipCount > 1 &&
      sourceDurationSec >= 90 &&
      maxClips > 1;
    const previousPlanPayload = previousVersion?.payload as { title?: unknown } | undefined;
    const previousTitle =
      previousPlan && typeof previousPlanPayload?.title === 'string'
        ? previousPlanPayload.title
        : previousPlan?.title;

    const candidates: EditSegment[] = [];
    for (const window of windows) {
      const prompt = buildCandidateSegmentsPrompt({
        format: job.format,
        targetDurationSec: job.targetDurationSec,
        sourceDurationSec,
        windowStartSec: window.startSec,
        windowEndSec: window.endSec,
        lines: window.lines,
        feedback,
        previousSegments,
        regenerate,
        multiClip,
        maxClips,
      });
      const completion = await deps.llm.completeJson({
        task: 'plan_candidates',
        ...prompt,
        schema: candidateSegmentsSchema,
        temperature: 0.2,
        signal: ctx.signal,
      });
      const parsed = candidateSegmentsSchema.parse(completion.data);
      candidates.push(...parsed.segments);
      recordLlmUsage(db, job.id, 'plan_candidates', completion.usage, { provider: completion.provider, model: completion.model });
    }

    const effectiveTarget = Math.min(job.targetDurationSec, sourceDurationSec);
    const tightenEnabled = (job.input as { tighten?: boolean }).tighten !== false;
    const tighten = (segments: EditSegment[]) =>
      tightenEnabled ? tightenSegments(segments, transcript.words, { style: 'youtube' }) : segments;

    if (multiClip) {
      const clips = selectHighlightClips(candidates, sourceDurationSec, effectiveTarget, maxClips);
      if (clips.length === 0) throw new NoUsableSegmentsError();
      for (const clip of clips) {
        clip.segments = tighten(clip.segments);
        if (/^Highlight \d+$/.test(clip.title)) {
          const clipText = transcriptTextForSegments(transcript.words, clip.segments).split(/\s+/).slice(0, 8).join(' ');
          if (clipText) clip.title = clipText.slice(0, 100);
        }
      }
      const cleanedPlan = humanizeDeep({ title: `${clips.length} highlight clips`, clips });
      addVersion(db, {
        jobId: job.id,
        kind: 'plan',
        payload: cleanedPlan,
        createdBy: 'generated',
        ...(fb?.text ? { feedback: fb.text } : {}),
      });
      addJobEvent(db, job.id, 'plan_ready', `Edit plan ready: ${clips.length} highlight clips`);
      transitionJob(db, job.id, 'planning', 'rendering');
      return;
    }

    const selectedRaw = selectCandidateSegments(candidates, sourceDurationSec, effectiveTarget);
    if (selectedRaw.length === 0) throw new NoUsableSegmentsError();
    const selected = tighten(selectedRaw);

    const selectedText = transcriptTextForSegments(transcript.words, selected);
    const headerPrompt = buildPlanHeaderPrompt({
      format: job.format,
      selectedText,
      feedback,
      regenerate,
      ...(previousTitle ? { previousTitle } : {}),
    });
    const headerCompletion = await deps.llm.completeJson({
      task: 'plan_header',
      ...headerPrompt,
      schema: planHeaderSchema,
      temperature: 0.5,
      signal: ctx.signal,
    });
    const header = planHeaderSchema.parse(headerCompletion.data);
    recordLlmUsage(db, job.id, 'plan_header', headerCompletion.usage, { provider: headerCompletion.provider, model: headerCompletion.model });

    const plan = normalizeEditPlan(
      {
        title: header.title,
        ...(header.hookText ? { hookText: header.hookText } : {}),
        segments: selected,
      },
      sourceDurationSec,
      effectiveTarget,
    );

    const cleanedPlan = humanizeDeep(plan);
    addVersion(db, {
      jobId: job.id,
      kind: 'plan',
      payload: cleanedPlan,
      createdBy: 'generated',
      ...(fb?.text ? { feedback: fb.text } : {}),
    });
    addJobEvent(db, job.id, 'plan_ready', `Edit plan ready: ${cleanedPlan.title}`);
    transitionJob(db, job.id, 'planning', 'rendering');
  };
}
