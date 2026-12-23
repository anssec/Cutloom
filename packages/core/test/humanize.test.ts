import { describe, expect, it } from 'vitest';
import { cleanDisplayText, humanizeDeep, humanizeText, normalizeTypography } from '../src/domain/humanize';

describe('humanizeText', () => {
  it('replaces em and en dashes and fixes punctuation', () => {
    expect(normalizeTypography('five tools\u2014one for each job')).toBe('five tools, one for each job');
    expect(normalizeTypography('30\u201390 seconds')).toBe('30-90 seconds');
    expect(normalizeTypography('“Hello”…')).toBe('"Hello"...');
  });

  it('removes invisible characters', () => {
    expect(normalizeTypography('a\u200Bb\uFEFFc')).toBe('abc');
  });

  it('replaces stock AI phrases outside URLs', () => {
    expect(humanizeText('Let us delve into this seamless tool.')).toBe('Let us look at this clean tool.');
    expect(humanizeText('Follow for more tips at https://example.com/follow-for-more')).toBe(
      'tips at https://example.com/follow-for-more',
    );
  });

  it('cleans nested payload strings', () => {
    const out = humanizeDeep({ title: 'Tools\u2014free', tags: ['delve', 'ok'] });
    expect(out).toEqual({ title: 'Tools, free', tags: ['look', 'ok'] });
  });

  it('cleanDisplayText only fixes typography, not vocabulary', () => {
    expect(cleanDisplayText('Let us delve\u2014now')).toBe('Let us delve, now');
  });
});
