import type { JobFormat } from '../domain/job';
import type { EditSegment, EditPlan } from '../domain/plan';
import type { TranscriptLine } from '../domain/transcript';
import { HUMAN_WRITING_RULES, REEL_HOOK_PLAYBOOK, YOUTUBE_PLAYBOOK } from './playbooks';

const CUT_RULES =
  'Cut like an editor: every clip must start and end on a complete thought at a natural beat, never mid-word or mid-sentence. Keep the speaker\'s meaning. Prefer clean sentence boundaries over tight middle-of-sentence trims. Long pauses and isolated um/uh are tightened automatically after selection, so pick for content, not to dodge pauses.';

export interface CandidateSegmentsPromptContext {
  format: JobFormat;
  targetDurationSec: number;
  sourceDurationSec: number;
  windowStartSec: number;
  windowEndSec: number;
  lines: TranscriptLine[];
  feedback?: string;
  previousSegments?: EditSegment[];
  regenerate?: boolean;
  multiClip?: boolean;
  maxClips?: number;
}

export interface PlanHeaderPromptContext {
  format: JobFormat;
  selectedText: string;
  feedback?: string;
  regenerate?: boolean;
  previousTitle?: string;
}

export interface Prompt {
  system: string;
  user: string;
}

const JSON_ONLY_SYSTEM =
  'You are an expert video editor working for a short-form and long-form creator. Return only valid JSON that matches the requested schema. Do not include markdown fences, comments or any text outside the JSON.';

function formatTranscriptLines(lines: TranscriptLine[]): string {
  return lines
    .map((line) => `[${line.start.toFixed(2)}s - ${line.end.toFixed(2)}s] ${line.text}`)
    .join('\n');
}

export function buildCandidateSegmentsPrompt(ctx: CandidateSegmentsPromptContext): Prompt {
  const formatLabel = ctx.format === 'short' ? 'short vertical video (9:16)' : 'long-form video (16:9)';
  const parts = [
    HUMAN_WRITING_RULES,
    CUT_RULES,
    `Format: ${ctx.format} - ${formatLabel}.`,
    `Source length: ${ctx.sourceDurationSec} seconds.`,
    `Target duration for the finished edit: ${ctx.targetDurationSec} seconds.`,
    `Transcript window: ${ctx.windowStartSec} seconds to ${ctx.windowEndSec} seconds.`,
    'Choose up to 6 self-contained segments from this window that belong in the finished video. Every start and end must be inside the window and inside the source length. Do not invent timestamps or content that is not in the transcript.',
    ctx.multiClip
      ? `Find up to ${ctx.maxClips ?? 3} separate, non-overlapping highlights for individual Shorts. Each highlight must be ONE continuous span (start to end inside the window), between 10 and ${ctx.targetDurationSec} seconds long, and must make sense on its own with a hook and conclusion. Rank them by how strong/self-contained they are.`
      : ctx.format === 'short'
        ? `For a short video, pick the strongest complete moments that work without extra context. Each clip must open with a hook in the first 1-3 seconds.`
        : 'For a long-form video, keep and trim coherent sections; drop filler, intros and outros.',
    ctx.multiClip
      ? `${REEL_HOOK_PLAYBOOK}\n${YOUTUBE_PLAYBOOK}\nReturn JSON with this exact shape: {"segments":[{"start":number,"end":number,"title":string,"hookText":string,"reason":string,"score":number}]}. title is a short clip title (max 100 chars), hookText is an optional opening hook (max 140 chars), score is 0-100, and reason explains why this moment is a strong self-contained highlight. Prefer the Hook-Value-Payoff-CTA structure that performs best for Shorts.`
      : 'Return JSON with this exact shape: {"segments":[{"start":number,"end":number,"reason":string,"score":number}]}. start and end are seconds; score is 0-100 for how compelling the segment is; reason is a short justification.',
    'Transcript lines (timestamps are source-relative seconds):',
    formatTranscriptLines(ctx.lines),
  ];
  if (ctx.feedback && ctx.feedback.trim()) {
    parts.push(`Owner feedback to follow: ${ctx.feedback.trim()}`);
  }
  if (ctx.previousSegments && ctx.previousSegments.length > 0) {
    parts.push(`Previous selection (JSON): ${JSON.stringify(ctx.previousSegments)}`);
  }
  if (ctx.regenerate) {
    parts.push('Make a meaningfully different take from the previous selection where possible, unless the feedback asks for something specific.');
  }
  return { system: JSON_ONLY_SYSTEM, user: parts.join('\n') };
}

export function buildPlanHeaderPrompt(ctx: PlanHeaderPromptContext): Prompt {
  const parts = [
    HUMAN_WRITING_RULES,
    `Format: ${ctx.format}.`,
    ctx.format === 'short' ? REEL_HOOK_PLAYBOOK : YOUTUBE_PLAYBOOK,
    'Write a title and a short hook line for the video below. The title must be 100 characters or fewer. The hookText is optional (or null) and 140 characters or fewer.',
    'Return JSON with this exact shape: {"title":string,"hookText":string|null}.',
    'Selected video transcript:',
    ctx.selectedText,
  ];
  if (ctx.previousTitle) {
    parts.push(`Previous title: ${ctx.previousTitle}`);
  }
  if (ctx.feedback && ctx.feedback.trim()) {
    parts.push(`Owner feedback: ${ctx.feedback.trim()}`);
  }
  if (ctx.regenerate) {
    parts.push('Make a meaningfully different take than the previous title and hook where possible.');
  }
  return { system: JSON_ONLY_SYSTEM, user: parts.join('\n') };
}

export type { EditPlan };
