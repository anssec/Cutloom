import { describe, expect, it } from 'vitest';
import {
  transcriptToLines,
  splitTranscriptWindows,
  mapWordsToSegments,
  transcriptTextForSegments,
  type Transcript,
  type TranscriptLine,
} from '../src/domain/transcript';

const transcript: Transcript = {
  language: 'en',
  text: 'one two three four five six seven eight nine',
  words: [
    { start: 0, end: 0.5, text: 'one' },
    { start: 0.5, end: 1, text: 'two' },
    { start: 1, end: 1.5, text: 'three' },
    { start: 1.5, end: 2, text: 'four' },
    { start: 2, end: 2.5, text: 'five' },
    { start: 2.5, end: 3, text: 'six' },
    { start: 3, end: 3.5, text: 'seven' },
    { start: 3.5, end: 4, text: 'eight' },
    { start: 4, end: 4.5, text: '' },
    { start: 4.5, end: 5, text: 'nine' },
  ],
};

describe('transcriptToLines', () => {
  it('groups words and takes times from first and last word', () => {
    const lines = transcriptToLines(transcript, 8);
    expect(lines).toEqual([
      { start: 0, end: 4, text: 'one two three four five six seven eight' },
      { start: 4.5, end: 5, text: 'nine' },
    ]);
  });
});

describe('splitTranscriptWindows', () => {
  it('returns one window for short input', () => {
    const lines: TranscriptLine[] = [
      { start: 0, end: 1, text: 'hello' },
      { start: 1, end: 2, text: 'world' },
    ];
    const windows = splitTranscriptWindows(lines, 1000, 1);
    expect(windows).toHaveLength(1);
    expect(windows[0].lines).toHaveLength(2);
  });

  it('covers every line, overlaps consecutive windows and stays under maxChars', () => {
    const lines: TranscriptLine[] = Array.from({ length: 12 }, (_, i) => ({
      start: i * 2,
      end: i * 2 + 1.9,
      text: `line-${i}`.padEnd(20, 'x'),
    }));
    const windows = splitTranscriptWindows(lines, 50, 3);
    expect(windows.length).toBeGreaterThan(1);
    const covered = new Set(windows.flatMap((w) => w.lines.map((l) => l.text)));
    expect(covered.size).toBe(lines.length);
    for (const w of windows) {
      const text = w.lines.map((l) => l.text).join(' ');
      expect(text.length).toBeLessThanOrEqual(50);
      expect(w.startSec).toBe(w.lines[0].start);
      expect(w.endSec).toBe(w.lines[w.lines.length - 1].end);
    }
    for (let i = 1; i < windows.length; i++) {
      expect(windows[i].startSec).toBeLessThan(windows[i - 1].endSec);
      expect(windows[i].startSec).toBeGreaterThanOrEqual(windows[i - 1].startSec);
    }
  });

  it('returns nothing for empty input', () => {
    expect(splitTranscriptWindows([], 100, 1)).toEqual([]);
  });
});

describe('mapWordsToSegments', () => {
  it('shifts word times onto the output timeline and drops words outside segments', () => {
    const words = [
      { start: 4, end: 4.5, text: 'outside' },
      { start: 11, end: 12, text: 'a' },
      { start: 14.5, end: 15.5, text: 'b' },
      { start: 20, end: 21, text: 'c' },
      { start: 25, end: 26, text: 'after' },
    ];
    const result = mapWordsToSegments(words, [
      { start: 10, end: 15, reason: 'one' },
      { start: 20, end: 23, reason: 'two' },
    ]);
    expect(result.durationSec).toBe(8);
    expect(result.words).toEqual([
      { start: 1, end: 2, text: 'a' },
      { start: 4.5, end: 5, text: 'b' },
      { start: 5, end: 6, text: 'c' },
    ]);
    expect(transcriptTextForSegments(words, [
      { start: 10, end: 15, reason: 'one' },
      { start: 20, end: 23, reason: 'two' },
    ])).toBe('a b c');
  });
});
