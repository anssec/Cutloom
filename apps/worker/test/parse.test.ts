import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseLlmJson } from '../src/llm/parse';

const schema = z.object({
  subtopics: z.array(
    z.object({
      title: z.string().min(3).max(80),
      angle: z.string().max(20),
    }),
  ),
  keywords: z.array(z.string()).max(2),
});

describe('parseLlmJson', () => {
  it('accepts values that already match', () => {
    const result = parseLlmJson(schema, {
      subtopics: [{ title: 'Espresso', angle: 'short' }],
      keywords: ['a'],
    });
    expect(result.ok).toBe(true);
  });

  it('trims over-long strings instead of failing the job', () => {
    const result = parseLlmJson(schema, {
      subtopics: [{ title: 'Espresso origins in Italy', angle: 'a'.repeat(120) }],
      keywords: ['a'],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subtopics[0].angle).toHaveLength(20);
      expect(result.data.subtopics[0].title).toBe('Espresso origins in Italy');
    }
  });

  it('trims over-long arrays too', () => {
    const result = parseLlmJson(schema, {
      subtopics: [{ title: 'Espresso', angle: 'short' }],
      keywords: ['a', 'b', 'c', 'd'],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.keywords).toEqual(['a', 'b']);
  });

  it('still fails on structural problems', () => {
    const result = parseLlmJson(schema, { subtopics: 'nope', keywords: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('subtopics');
  });

  it('fails when values are missing', () => {
    const result = parseLlmJson(schema, {});
    expect(result.ok).toBe(false);
  });
});
