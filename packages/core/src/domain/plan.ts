import { z } from 'zod';

export const editSegmentSchema = z.object({
  start: z.number(),
  end: z.number(),
  reason: z.string(),
  score: z.number().optional(),
});

export type EditSegment = z.infer<typeof editSegmentSchema>;

export const editPlanSchema = z.object({
  title: z.string(),
  hookText: z.string().optional(),
  segments: z.array(editSegmentSchema),
  musicMood: z.string().optional(),
});

export type EditPlan = z.infer<typeof editPlanSchema>;

export const candidateClipSchema = z.object({
  start: z.number(),
  end: z.number(),
  reason: z.string(),
  score: z.number().optional(),
  title: z.string().optional(),
  hookText: z.string().optional(),
});

export type CandidateClip = z.infer<typeof candidateClipSchema>;

export const candidateSegmentsSchema = z.object({
  segments: z.array(candidateClipSchema),
});

export const clipPlanSchema = z.object({
  index: z.number().int().nonnegative(),
  title: z.string(),
  hookText: z.string().optional(),
  reason: z.string(),
  score: z.number(),
  segments: z.array(editSegmentSchema).min(1),
});

export type ClipPlan = z.infer<typeof clipPlanSchema>;

export const multiClipPlanSchema = z.object({
  title: z.string(),
  clips: z.array(clipPlanSchema).min(1),
});

export type MultiClipPlan = z.infer<typeof multiClipPlanSchema>;

export const planHeaderSchema = z.object({
  title: z.string(),
  hookText: z.string().nullable().optional(),
});

export class NoUsableSegmentsError extends Error {
  constructor() {
    super('No usable segments remain after normalization');
    this.name = 'NoUsableSegmentsError';
  }
}

const MIN_SEGMENT_SEC = 0.5;
const MAX_SEGMENTS = 40;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampSegments(
  segments: EditSegment[],
  sourceDurationSec: number,
): Array<EditSegment & { start: number; end: number }> {
  const result: EditSegment[] = [];
  for (const segment of segments) {
    const start = clamp(segment.start, 0, sourceDurationSec);
    const end = clamp(segment.end, 0, sourceDurationSec);
    if (end - start < MIN_SEGMENT_SEC) continue;
    result.push({ ...segment, start, end, reason: segment.reason.slice(0, 300) });
  }
  return result;
}

export function selectCandidateSegments(
  candidates: EditSegment[],
  sourceDurationSec: number,
  targetDurationSec: number,
): EditSegment[] {
  const clamped = clampSegments(candidates, sourceDurationSec);
  const ordered = [...clamped].sort((a, b) => (b.score ?? 50) - (a.score ?? 50) || a.start - b.start);
  const accepted: EditSegment[] = [];
  let total = 0;
  for (const candidate of ordered) {
    if (total >= targetDurationSec) break;
    const overlaps = accepted.some((segment) => candidate.start < segment.end && candidate.end > segment.start);
    if (overlaps) continue;
    const remaining = targetDurationSec - total;
    const duration = candidate.end - candidate.start;
    const end = duration > remaining ? candidate.start + remaining : candidate.end;
    if (end - candidate.start < MIN_SEGMENT_SEC) continue;
    accepted.push({ ...candidate, end });
    total += end - candidate.start;
  }
  return accepted.sort((a, b) => a.start - b.start);
}

export function normalizeEditPlan(
  plan: Pick<EditPlan, 'title' | 'hookText' | 'musicMood'> & { segments: EditSegment[] },
  sourceDurationSec: number,
  targetDurationSec: number,
): EditPlan {
  const sorted = clampSegments(plan.segments, sourceDurationSec).sort(
    (a, b) => a.start - b.start || a.end - b.end,
  );
  const resolved: EditSegment[] = [];
  let cursor = 0;
  for (const segment of sorted) {
    if (resolved.length >= MAX_SEGMENTS) break;
    const start = Math.max(segment.start, cursor);
    const end = segment.end;
    if (end - start < MIN_SEGMENT_SEC) continue;
    resolved.push({ ...segment, start, end });
    cursor = end;
  }
  const trimmed: EditSegment[] = [];
  let total = 0;
  for (const segment of resolved) {
    if (total >= targetDurationSec) break;
    const remaining = targetDurationSec - total;
    const end = Math.min(segment.end, segment.start + remaining);
    if (end - segment.start < MIN_SEGMENT_SEC) continue;
    trimmed.push({ ...segment, end });
    total += end - segment.start;
  }
  if (trimmed.length === 0) throw new NoUsableSegmentsError();
  return {
    title: plan.title.slice(0, 100),
    ...(plan.hookText !== undefined ? { hookText: plan.hookText.slice(0, 140) } : {}),
    ...(plan.musicMood !== undefined ? { musicMood: plan.musicMood.slice(0, 40) } : {}),
    segments: trimmed,
  };
}

export function selectHighlightClips(
  candidates: CandidateClip[],
  sourceDurationSec: number,
  targetDurationSec: number,
  maxClips: number,
): ClipPlan[] {
  const usable: CandidateClip[] = [];
  for (const candidate of candidates) {
    const start = clamp(candidate.start, 0, sourceDurationSec);
    let end = clamp(candidate.end, 0, sourceDurationSec);
    if (end - start < MIN_SEGMENT_SEC) continue;
    if (end - start > targetDurationSec) end = start + targetDurationSec;
    if (end - start < MIN_SEGMENT_SEC) continue;
    usable.push({ ...candidate, start, end });
  }
  const ordered = [...usable].sort((a, b) => (b.score ?? 50) - (a.score ?? 50) || a.start - b.start);
  const accepted: CandidateClip[] = [];
  for (const candidate of ordered) {
    if (accepted.length >= maxClips) break;
    const overlaps = accepted.some((segment) => candidate.start < segment.end && candidate.end > segment.start);
    if (overlaps) continue;
    accepted.push(candidate);
  }
  const clips: ClipPlan[] = [];
  for (const candidate of accepted) {
    const fallbackTitle = `Highlight ${clips.length + 1}`;
    const title = (candidate.title?.trim() || fallbackTitle).slice(0, 100);
    try {
      const normalized = normalizeEditPlan(
        {
          title,
          ...(candidate.hookText?.trim() ? { hookText: candidate.hookText.trim() } : {}),
          segments: [
            {
              start: candidate.start,
              end: candidate.end,
              reason: (candidate.reason || '').slice(0, 300),
              ...(candidate.score !== undefined ? { score: candidate.score } : {}),
            },
          ],
        },
        sourceDurationSec,
        targetDurationSec,
      );
      clips.push({
        index: clips.length,
        title: normalized.title,
        ...(normalized.hookText ? { hookText: normalized.hookText } : {}),
        reason: (candidate.reason || '').slice(0, 300),
        score: typeof candidate.score === 'number' ? candidate.score : 50,
        segments: normalized.segments,
      });
    } catch (error) {
      if (!(error instanceof NoUsableSegmentsError)) throw error;
    }
  }
  return clips;
}

/** Accept either a multi-clip plan ({ title, clips }) or a single-clip plan ({ title, segments }). */
export function clipsFromPlan(plan: unknown): ClipPlan[] {
  const multi = multiClipPlanSchema.safeParse(plan);
  if (multi.success) return multi.data.clips;
  const single = editPlanSchema.parse(plan);
  return [
    {
      index: 0,
      title: single.title,
      ...(single.hookText !== undefined ? { hookText: single.hookText } : {}),
      reason: '',
      score: 100,
      segments: single.segments,
    },
  ];
}
