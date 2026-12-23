import type { EditSegment } from './plan';
import type { Word } from './transcript';

export type TightenStyle = 'youtube' | 'tight' | 'podcast';

export interface TightenOptions {
  style?: TightenStyle;
  removeFillers?: boolean;
  /** Longest gap kept inside a segment; longer pauses are shortened to a beat. */
  maxPauseSec?: number;
  /** Pause left mid-sentence when a long pause is shortened. */
  midPauseSec?: number;
  /** Pause left after a sentence when a long pause is shortened. */
  endPauseSec?: number;
  /** Removals smaller than this are skipped to avoid nervous jump cuts. */
  minCutSec?: number;
  /** Kept pieces shorter than this are merged into a neighbour. */
  minPieceSec?: number;
}

// Defaults from the MIT-licensed video-editing-skill (references/editing-rules.md).
const STYLES: Record<TightenStyle, { max: number; mid: number; end: number; minCut: number }> = {
  youtube: { max: 0.5, mid: 0.3, end: 0.45, minCut: 0.4 },
  tight: { max: 0.3, mid: 0.22, end: 0.25, minCut: 0.25 },
  podcast: { max: 0.8, mid: 0.4, end: 0.6, minCut: 0.6 },
};

const FILLERS = new Set(['um', 'uh', 'uhm', 'umm', 'er', 'erm', 'ah', 'hmm']);
const MAX_SEGMENTS = 40;
const EPS = 1e-6;

function normalizeWord(text: string): string {
  return text.toLowerCase().replace(/[^a-z']/g, '');
}

function endsSentence(text: string): boolean {
  return /[.!?…]["')\]]?$/.test(text.trim());
}

function inSegment(word: Word, start: number, end: number): boolean {
  const mid = (word.start + word.end) / 2;
  return mid >= start && mid <= end;
}

/**
 * First-pass tightening for source edits: remove isolated filler words (um, uh, ...) and
 * shorten long dead-air pauses to natural beats, like the video-editing-skill cut planner.
 * Only cuts the gaps and fillers; words are never rewritten. Returns new non-overlapping
 * segments, or the original segments when tightening would produce nothing usable.
 */
export function tightenSegments(
  segments: EditSegment[],
  words: Word[],
  opts: TightenOptions = {},
): EditSegment[] {
  if (segments.length === 0 || words.length === 0) return segments;
  const style = STYLES[opts.style ?? 'youtube'];
  const maxPause = opts.maxPauseSec ?? style.max;
  const midPause = opts.midPauseSec ?? style.mid;
  const endPause = opts.endPauseSec ?? style.end;
  const minCut = opts.minCutSec ?? style.minCut;
  const minPiece = opts.minPieceSec ?? 0.4;
  const removeFillers = opts.removeFillers ?? true;
  const sortedWords = [...words].sort((a, b) => a.start - b.start || a.end - b.end);
  const result: EditSegment[] = [];

  for (const segment of segments) {
    const segmentWords = sortedWords.filter((word) => inSegment(word, segment.start, segment.end));
    if (segmentWords.length === 0) {
      result.push(segment);
      continue;
    }
    const pieces: Array<{ start: number; end: number }> = [];
    let cursor = segment.start;
    let previous: Word | null = null;

    const closeAt = (end: number) => {
      if (end - cursor >= minPiece - EPS) pieces.push({ start: cursor, end });
    };

    for (let index = 0; index < segmentWords.length; index++) {
      const word = segmentWords[index];
      const next = segmentWords[index + 1] ?? null;
      const gapBefore = previous ? word.start - previous.end : word.start - cursor;
      if (previous && gapBefore > maxPause) {
        const beat = endsSentence(previous.text) || gapBefore > 1.5 ? endPause : midPause;
        const cutEnd = Math.min(word.start, previous.end + beat);
        if (word.start - cutEnd >= minCut) {
          closeAt(cutEnd);
          cursor = word.start;
        }
      }

      if (removeFillers) {
        const normalized = normalizeWord(word.text);
        const previousIsFiller = previous ? FILLERS.has(normalizeWord(previous.text)) : false;
        const nextIsFiller = next ? FILLERS.has(normalizeWord(next.text)) : false;
        const gapAfter = next ? next.start - word.end : segment.end - word.end;
        const isolated = gapBefore >= 0.05 || gapAfter >= 0.05;
        const isAgreement = normalized === 'hmm' && previousIsFiller === false && /\bmm\b/i.test(previous?.text ?? '');
        if (FILLERS.has(normalized) && isolated && !isAgreement && !previousIsFiller) {
          if (word.start - cursor >= minPiece - EPS) {
            pieces.push({ start: cursor, end: word.end > word.start ? word.start : word.start });
          }
          cursor = Math.max(cursor, word.end);
          previous = word;
          continue;
        }
      }
      previous = word;
    }
    if (segment.end - cursor >= minPiece - EPS || pieces.length === 0) {
      if (segment.end > cursor) pieces.push({ start: cursor, end: segment.end });
    }

    // Merge very short pieces into a touching neighbour so nothing flashes.
    const merged: Array<{ start: number; end: number }> = [];
    for (const piece of pieces) {
      const last = merged[merged.length - 1];
      if (last && (piece.end - piece.start < minPiece - EPS || last.end - last.start < minPiece - EPS)) {
        last.end = piece.end;
      } else {
        merged.push({ ...piece });
      }
    }
    const cleaned = merged.filter((piece) => piece.end - piece.start >= 0.2 - EPS);
    if (cleaned.length === 0) {
      result.push(segment);
      continue;
    }
    for (const piece of cleaned) {
      result.push({
        start: Number(piece.start.toFixed(3)),
        end: Number(piece.end.toFixed(3)),
        reason: segment.reason,
        ...(segment.score !== undefined ? { score: segment.score } : {}),
      });
    }
    if (result.length >= MAX_SEGMENTS) break;
  }
  const trimmed = result.slice(0, MAX_SEGMENTS).filter((segment) => segment.end - segment.start >= 0.3 - EPS);
  return trimmed.length > 0 ? trimmed : segments;
}
