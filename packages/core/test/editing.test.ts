import { describe, expect, it } from 'vitest';
import { tightenSegments } from '../src/domain/editing';
import type { EditSegment } from '../src/domain/plan';
import type { Word } from '../src/domain/transcript';

const w = (text: string, start: number, end: number): Word => ({ text, start, end });

describe('tightenSegments', () => {
  it('shortens a long pause after a sentence to a natural beat', () => {
    const words = [w('Hello', 0, 0.3), w('world.', 0.3, 0.7), w('Next', 3, 3.3), w('part', 3.3, 3.6)];
    const segments: EditSegment[] = [{ start: 0, end: 3.6, reason: 'clip' }];
    const out = tightenSegments(segments, words, { style: 'youtube' });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ start: 0, end: 1.15 });
    expect(out[1]).toMatchObject({ start: 3, end: 3.6 });
  });

  it('leaves a short pause untouched', () => {
    const words = [w('Hello', 0, 0.3), w('world', 0.3, 0.7), w('again', 1.0, 1.4)];
    const segments: EditSegment[] = [{ start: 0, end: 1.4, reason: 'clip' }];
    expect(tightenSegments(segments, words)).toEqual(segments);
  });

  it('removes isolated filler words like um and uh', () => {
    const words = [
      w('This', 0, 0.2),
      w('is', 0.2, 0.4),
      w('um', 0.6, 0.8),
      w('great', 0.8, 1.2),
    ];
    const segments: EditSegment[] = [{ start: 0, end: 1.2, reason: 'clip' }];
    const out = tightenSegments(segments, words, { style: 'tight', removeFillers: true });
    const covered = out.map((s) => [s.start, s.end]);
    expect(covered.some(([s, e]) => s <= 0.6 && e >= 0.8)).toBe(false);
    expect(out[0].start).toBe(0);
    expect(out[out.length - 1].end).toBe(1.2);
  });

  it('keeps original segments when nothing useful can be produced', () => {
    const words = [w('hi', 0, 1)];
    const segments: EditSegment[] = [{ start: 0, end: 1, reason: 'clip' }];
    expect(tightenSegments(segments, words)).toEqual(segments);
  });

  it('does not touch segments outside the words', () => {
    const words = [w('hi', 10, 11)];
    const segments: EditSegment[] = [{ start: 0, end: 2, reason: 'clip' }];
    expect(tightenSegments(segments, words)).toEqual(segments);
  });
});
