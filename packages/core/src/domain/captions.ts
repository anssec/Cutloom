import { z } from 'zod';
import { containsDevanagari, toHinglish } from './hinglish';
import { normalizeTypography } from './humanize';
import type { Word } from './transcript';
import type { EditSegment } from './plan';

export interface CaptionCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface CaptionCueOptions {
  maxWords?: number;
  maxChars?: number;
  maxDurationSec?: number;
}

export const captionCueSchema = z
  .object({
    startSec: z.number().finite().min(0),
    endSec: z.number().finite().positive(),
    text: z.string().trim().min(1).max(240),
  })
  .refine((cue) => cue.endSec > cue.startSec, { message: 'Caption end must be after its start.' });

export const captionTrackSchema = z.object({
  language: z.string().max(32).optional(),
  cues: z.array(captionCueSchema).min(1).max(5000),
});

export type CaptionTrack = z.infer<typeof captionTrackSchema>;

const SENTENCE_END = /[.!?]["')\]]?$/;
const PAUSE_GAP_SEC = 0.7;

/**
 * Hindi (and mixed Hindi-English) transcripts are shown as Latin-script Hinglish captions.
 * English videos are left untouched. Devanagari detection also covers videos Whisper
 * labels as English but which contain Hindi words.
 */
export function captionWords(words: Word[], language?: string): Word[] {
  const isHindi = (language ?? '').toLowerCase().startsWith('hi') || words.some((word) => containsDevanagari(word.text));
  return words.map((word) => ({
    ...word,
    text: normalizeTypography(isHindi ? toHinglish(word.text) : word.text),
  }));
}

export function buildCaptionCues(words: Word[], opts: CaptionCueOptions = {}): CaptionCue[] {
  const maxWords = opts.maxWords ?? 5;
  const maxChars = opts.maxChars ?? 36;
  const maxDurationSec = opts.maxDurationSec ?? 4;
  const cues: CaptionCue[] = [];
  let current: Word[] = [];
  let currentText = '';

  const flush = () => {
    if (current.length === 0) return;
    const first = current[0];
    const last = current[current.length - 1];
    cues.push({
      startSec: first.start,
      endSec: Math.max(last.end, first.start + 0.01),
      text: currentText,
    });
    current = [];
    currentText = '';
  };

  for (const word of words) {
    const text = word.text.trim();
    if (!text) continue;
    if (current.length > 0) {
      const last = current[current.length - 1];
      const gap = word.start - last.end;
      const tooMany = current.length >= maxWords;
      const tooLong = currentText.length + 1 + text.length > maxChars;
      const tooLongDuration = word.end - current[0].start > maxDurationSec;
      const afterSentence = SENTENCE_END.test(currentText);
      if (tooMany || tooLong || tooLongDuration || gap > PAUSE_GAP_SEC || afterSentence) flush();
    }
    currentText = current.length === 0 ? text : `${currentText} ${text}`;
    current.push({ ...word, text });
  }
  flush();
  return cues;
}

export function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '/')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatAssTime(seconds: number): string {
  const totalCentiseconds = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(totalCentiseconds / 360000);
  const minutes = Math.floor((totalCentiseconds % 360000) / 6000);
  const secs = Math.floor((totalCentiseconds % 6000) / 100);
  const centis = totalCentiseconds % 100;
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  return `${hours}:${pad(minutes)}:${pad(secs)}.${pad(centis)}`;
}

export interface AssOptions {
  font?: string;
  fontSize?: number;
  playResX?: number;
  playResY?: number;
  marginV?: number;
}

export function buildAss(cues: CaptionCue[], opts: AssOptions = {}): string {
  const font = opts.font ?? 'Noto Sans';
  const playResX = opts.playResX ?? 1080;
  const playResY = opts.playResY ?? 1920;
  const fontSize = opts.fontSize ?? (playResY > playResX ? 64 : 48);
  const marginV = opts.marginV ?? (playResY > playResX ? 220 : 80);
  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${font},${fontSize},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,2,60,60,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  for (const cue of cues) {
    lines.push(
      `Dialogue: 0,${formatAssTime(cue.startSec)},${formatAssTime(cue.endSec)},Default,,0,0,0,,${escapeAssText(cue.text)}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Build the initial, already-transliterated caption track for a transcript. */
export function buildCaptionTrack(transcript: { language?: string; words: Word[] }): CaptionTrack {
  return {
    ...(transcript.language ? { language: transcript.language } : {}),
    cues: buildCaptionCues(captionWords(transcript.words, transcript.language)),
  };
}

/**
 * Clean up owner-edited caption cues before storing them: trim text, sort by start time,
 * and make sure every cue has a positive duration. Timings are preserved.
 */
export function normalizeCaptionCues(cues: CaptionCue[]): CaptionCue[] {
  return cues
    .map((cue) => ({
      startSec: Math.max(0, Math.round(cue.startSec * 1000) / 1000),
      endSec: Math.max(0, Math.round(cue.endSec * 1000) / 1000),
      text: cue.text.trim().replace(/\s+/g, ' '),
    }))
    .filter((cue) => cue.text.length > 0 && cue.endSec > cue.startSec)
    .sort((a, b) => a.startSec - b.startSec);
}

/**
 * Map caption cues from source transcript time onto the edited output timeline.
 * Mirrors mapWordsToSegments so edited captions still line up after cuts.
 */
export function mapCuesToSegments(
  cues: CaptionCue[],
  segments: EditSegment[],
): { cues: CaptionCue[]; durationSec: number } {
  const mapped: CaptionCue[] = [];
  let offset = 0;
  for (const segment of segments) {
    const duration = Math.max(0, segment.end - segment.start);
    for (const cue of cues) {
      const midpoint = (cue.startSec + cue.endSec) / 2;
      if (midpoint < segment.start || midpoint > segment.end) continue;
      const start = offset + Math.max(0, Math.min(duration, cue.startSec - segment.start));
      const end = offset + Math.max(0, Math.min(duration, cue.endSec - segment.start));
      if (end > start) mapped.push({ startSec: start, endSec: end, text: cue.text });
    }
    offset += duration;
  }
  return { cues: mapped, durationSec: offset };
}
