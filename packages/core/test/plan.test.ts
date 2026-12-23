import { describe, expect, it } from 'vitest';
import { clipsFromPlan, normalizeEditPlan, selectCandidateSegments, selectHighlightClips, NoUsableSegmentsError } from '../src/domain/plan';

describe('normalizeEditPlan', () => {
  it('clamps, removes overlaps, sorts and trims to target', () => {
    const plan = {
      title: 'Test',
      segments: [
        { start: 20, end: 28, reason: 'second' },
        { start: 0, end: 15, reason: 'first' },
        { start: 5, end: 9, reason: 'overlap' },
        { start: 50, end: 65, reason: 'clamped' },
      ],
    };
    const out = normalizeEditPlan(plan, 60, 20);
    expect(out.segments).toHaveLength(2);
    expect(out.segments[0]).toMatchObject({ start: 0, end: 15, reason: 'first' });
    expect(out.segments[1]).toMatchObject({ start: 20, end: 25, reason: 'second' });
  });
  it('throws when nothing usable remains', () => {
    expect(() =>
      normalizeEditPlan({ title: 'x', segments: [{ start: 10, end: 10.1, reason: 'tiny' }] }, 60, 30),
    ).toThrow(NoUsableSegmentsError);
  });
  it('caps segments and trims long text fields', () => {
    const segments = Array.from({ length: 45 }, (_, i) => ({
      start: i * 2,
      end: i * 2 + 1,
      reason: 'r'.repeat(400),
    }));
    const out = normalizeEditPlan({ title: 't'.repeat(200), hookText: 'h'.repeat(200), musicMood: 'm'.repeat(80), segments }, 120, 120);
    expect(out.segments.length).toBeLessThanOrEqual(40);
    expect(out.title).toHaveLength(100);
    expect(out.hookText).toHaveLength(140);
    expect(out.musicMood).toHaveLength(40);
    expect(out.segments[0].reason).toHaveLength(300);
  });
});

describe('selectCandidateSegments', () => {
  it('prefers high scores, skips overlaps and respects the target', () => {
    const picked = selectCandidateSegments(
      [
        { start: 0, end: 8, reason: 'a', score: 90 },
        { start: 5, end: 12, reason: 'b', score: 95 },
        { start: 20, end: 30, reason: 'c', score: 80 },
      ],
      60,
      15,
    );
    expect(picked.map((s) => s.reason)).toEqual(['b', 'c']);
    expect(picked.reduce((n, s) => n + s.end - s.start, 0)).toBeLessThanOrEqual(15);
  });
  it('drops out-of-range and tiny candidates', () => {
    const picked = selectCandidateSegments(
      [
        { start: -5, end: 4, reason: 'clamped', score: 90 },
        { start: 10, end: 10.2, reason: 'tiny', score: 99 },
      ],
      20,
      10,
    );
    expect(picked).toHaveLength(1);
    expect(picked[0]).toMatchObject({ start: 0, end: 4, reason: 'clamped' });
  });
});

describe('selectHighlightClips', () => {
  it('picks non-overlapping highlights with titles, scores and trimmed lengths', () => {
    const clips = selectHighlightClips(
      [
        { start: 0, end: 50, reason: 'best', score: 95, title: 'Opening', hookText: 'Hook A' },
        { start: 20, end: 40, reason: 'overlap', score: 90, title: 'Overlap' },
        { start: 60, end: 90, reason: 'second', score: 80 },
        { start: 100, end: 130, reason: 'third', score: 70, title: 'Third clip' },
        { start: 140, end: 160, reason: 'fourth', score: 60, title: 'Fourth clip' },
      ],
      200,
      30,
      3,
    );
    expect(clips).toHaveLength(3);
    expect(clips[0]).toMatchObject({ index: 0, title: 'Opening', hookText: 'Hook A', score: 95 });
    expect(clips[0].segments[0]).toMatchObject({ start: 0, end: 30 });
    expect(clips[1]).toMatchObject({ index: 1, title: 'Highlight 2', score: 80 });
    expect(clips.map((clip) => clip.segments[0].start)).toEqual([0, 60, 100]);
  });

  it('accepts single-clip plans through clipsFromPlan', () => {
    const clips = clipsFromPlan({ title: 'Single', hookText: 'H', segments: [{ start: 0, end: 5, reason: 'r' }] });
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ index: 0, title: 'Single', hookText: 'H', score: 100 });
  });
});
