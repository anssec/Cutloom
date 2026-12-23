import { z } from 'zod';
import type { EditSegment } from './plan';

export const wordSchema = z.object({
  start: z.number(),
  end: z.number(),
  text: z.string(),
});

export const transcriptSchema = z.object({
  language: z.string(),
  text: z.string(),
  words: z.array(wordSchema),
});

export type Word = z.infer<typeof wordSchema>;
export type Transcript = z.infer<typeof transcriptSchema>;

export interface TranscriptLine {
  start: number;
  end: number;
  text: string;
}

export interface TranscriptWindow {
  startSec: number;
  endSec: number;
  lines: TranscriptLine[];
}

export function transcriptToLines(transcript: Transcript, maxWordsPerLine = 8): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  let words: Word[] = [];
  const flush = () => {
    const text = words
      .map((w) => w.text.trim())
      .filter(Boolean)
      .join(' ');
    if (text) {
      lines.push({ start: words[0].start, end: words[words.length - 1].end, text });
    }
    words = [];
  };
  for (const word of transcript.words) {
    if (!word.text.trim()) continue;
    words.push(word);
    if (words.length >= maxWordsPerLine) flush();
  }
  if (words.length) flush();
  return lines;
}

export function splitTranscriptWindows(
  lines: TranscriptLine[],
  maxChars: number,
  overlapSec: number,
): TranscriptWindow[] {
  if (lines.length === 0) return [];
  const windows: TranscriptWindow[] = [];
  let startIdx = 0;
  while (startIdx < lines.length) {
    let chars = 0;
    let endIdx = startIdx;
    for (let i = startIdx; i < lines.length; i++) {
      const piece = (chars > 0 ? 1 : 0) + lines[i].text.length;
      if (i > startIdx && chars + piece > maxChars) break;
      chars += piece;
      endIdx = i;
    }
    const slice = lines.slice(startIdx, endIdx + 1);
    windows.push({
      startSec: slice[0].start,
      endSec: slice[slice.length - 1].end,
      lines: slice,
    });
    if (endIdx === lines.length - 1) break;
    const threshold = slice[slice.length - 1].end - overlapSec;
    let nextIdx = startIdx + 1;
    while (nextIdx < lines.length && lines[nextIdx].start < threshold) nextIdx++;
    if (nextIdx <= startIdx) nextIdx = startIdx + 1;
    startIdx = nextIdx;
  }
  return windows;
}

export function wordBelongsToSegment(word: Word, segment: Pick<EditSegment, 'start' | 'end'>): boolean {
  const midpoint = (word.start + word.end) / 2;
  return midpoint >= segment.start && midpoint <= segment.end;
}

export function mapWordsToSegments(
  words: Word[],
  segments: EditSegment[],
): { words: Word[]; durationSec: number } {
  const mapped: Word[] = [];
  let offset = 0;
  for (const segment of segments) {
    const duration = segment.end - segment.start;
    for (const word of words) {
      if (!wordBelongsToSegment(word, segment)) continue;
      const start = offset + Math.max(0, Math.min(duration, word.start - segment.start));
      const end = offset + Math.max(0, Math.min(duration, word.end - segment.start));
      mapped.push({ start, end, text: word.text });
    }
    offset += duration;
  }
  return { words: mapped, durationSec: offset };
}

export function transcriptTextForSegments(words: Word[], segments: EditSegment[]): string {
  const parts: string[] = [];
  for (const word of words) {
    if (segments.some((segment) => wordBelongsToSegment(word, segment))) {
      parts.push(word.text.trim());
    }
  }
  return parts.filter(Boolean).join(' ');
}
