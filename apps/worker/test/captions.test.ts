import { describe, expect, it } from 'vitest';
import {
  buildAss,
  buildCaptionCues,
  buildCaptionTrack,
  captionWords,
  escapeAssText,
  formatAssTime,
  mapCuesToSegments,
  normalizeCaptionCues,
} from '../src/media/captions';
import type { Word } from '@video-workflow/core/domain';

const word = (text: string, start: number, end: number): Word => ({ text, start, end });

describe('buildCaptionCues', () => {
  it('splits cues at the max word count and keeps word times', () => {
    const words = ['one', 'two', 'three', 'four', 'five', 'six'].map((text, i) => word(text, i, i + 0.8));
    const cues = buildCaptionCues(words, { maxWords: 3 });
    expect(cues.map((cue) => cue.text)).toEqual(['one two three', 'four five six']);
    expect(cues[0]).toMatchObject({ startSec: 0, endSec: 2.8 });
  });

  it('splits at sentence punctuation and at gaps between words', () => {
    const punctuation = [
      word('Hello,', 0, 0.5),
      word('world.', 0.5, 1),
      word('Next', 1.2, 1.7),
      word('sentence', 1.7, 2.2),
    ];
    expect(buildCaptionCues(punctuation).map((cue) => cue.text)).toEqual(['Hello, world.', 'Next sentence']);
    const gapped = [word('hi', 0, 0.5), word('there', 2, 2.5)];
    expect(buildCaptionCues(gapped).map((cue) => cue.text)).toEqual(['hi', 'there']);
  });

  it('splits when the character limit would be exceeded', () => {
    const words = [word('hello', 0, 0.5), word('beautiful', 0.5, 1), word('world', 1, 1.5)];
    expect(buildCaptionCues(words, { maxChars: 12 }).map((cue) => cue.text)).toEqual(['hello', 'beautiful', 'world']);
  });

  it('ignores blank words', () => {
    const words = [word('one', 0, 0.5), word('   ', 0.5, 1), word('two', 1, 1.5)];
    expect(buildCaptionCues(words)).toEqual([{ startSec: 0, endSec: 1.5, text: 'one two' }]);
  });
});

describe('captionWords', () => {
  it('turns Hindi transcript words into Latin-script Hinglish captions', () => {
    const words = [word('नमस्ते', 0, 0.5), word('दोस्तों', 0.5, 1), word('वीडियो', 1, 1.5)];
    expect(captionWords(words, 'hi').map((w) => w.text)).toEqual(['namaste', 'doston', 'video']);
  });

  it('keeps English captions in English and cleans em dashes', () => {
    const words = [word('Hello', 0, 0.5), word('world', 0.5, 1)];
    expect(captionWords(words, 'en')).toEqual(words);
    const dashed = [word('Hello\u2014world', 0, 1)];
    expect(captionWords(dashed, 'en')[0].text).toBe('Hello, world');
  });

  it('handles mixed Hindi and English, even when Whisper labels it English', () => {
    const words = [word('AI', 0, 0.5), word('का', 0.5, 1), word('use', 1, 1.5), word('करो', 1.5, 2)];
    expect(captionWords(words, 'en').map((w) => w.text)).toEqual(['AI', 'ka', 'use', 'karo']);
  });
});

describe('formatAssTime', () => {
  it('formats seconds as H:MM:SS.cc', () => {
    expect(formatAssTime(0)).toBe('0:00:00.00');
    expect(formatAssTime(1.23)).toBe('0:00:01.23');
    expect(formatAssTime(3661.5)).toBe('1:01:01.50');
  });
});

describe('owner-edited caption tracks', () => {
  it('creates a transliterated track from a transcript', () => {
    const track = buildCaptionTrack({
      language: 'hi',
      words: [word('नमस्ते', 0, 0.5), word('दोस्तों', 0.5, 1)],
    });
    expect(track).toEqual({ language: 'hi', cues: [{ startSec: 0, endSec: 1, text: 'namaste doston' }] });
  });

  it('trims, sorts and drops invalid edited cues while keeping timings', () => {
    expect(
      normalizeCaptionCues([
        { startSec: 2, endSec: 3, text: '  second   line ' },
        { startSec: 0, endSec: 1, text: 'first' },
        { startSec: 4, endSec: 4, text: 'zero length' },
        { startSec: 5, endSec: 6, text: '   ' },
      ]),
    ).toEqual([
      { startSec: 0, endSec: 1, text: 'first' },
      { startSec: 2, endSec: 3, text: 'second line' },
    ]);
  });

  it('maps edited cues onto the edited output timeline after cuts', () => {
    const mapped = mapCuesToSegments(
      [
        { startSec: 0.5, endSec: 1.5, text: 'first' },
        { startSec: 3.2, endSec: 4.2, text: 'second' },
      ],
      [
        { start: 0, end: 2, reason: 'a' },
        { start: 3, end: 5, reason: 'b' },
      ],
    );
    expect(mapped.cues).toEqual([
      { startSec: 0.5, endSec: 1.5, text: 'first' },
      { startSec: 2.2, endSec: 3.2, text: 'second' },
    ]);
    expect(mapped.durationSec).toBe(4);
  });
});

describe('ASS generation', () => {
  it('escapes braces, backslashes and newlines', () => {
    expect(escapeAssText('hi {there}\\now\nline\r\nagain')).toBe('hi (there)/now line again');
  });

  it('builds a stylesheet with play resolution and dialogue lines', () => {
    const ass = buildAss([{ startSec: 0, endSec: 2, text: 'hi {there}' }], {
      playResX: 720,
      playResY: 1280,
      fontSize: 52,
    });
    expect(ass).toContain('PlayResX: 720');
    expect(ass).toContain('PlayResY: 1280');
    expect(ass).toContain('Noto Sans');
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,hi (there)');
    expect(ass).not.toContain('{there}');
  });
});
