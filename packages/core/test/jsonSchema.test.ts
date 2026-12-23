import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { candidateSegmentsSchema, planHeaderSchema } from '../src/domain/plan';
import { instagramMetadataSchema, youtubeMetadataSchema } from '../src/domain/metadata';
import { subtopicsSchema, topicScriptSchema, topicVisualPointsSchema } from '../src/domain/topic';

const schemas = {
  candidateSegmentsSchema,
  planHeaderSchema,
  youtubeMetadataSchema,
  instagramMetadataSchema,
  subtopicsSchema,
  topicScriptSchema,
  topicVisualPointsSchema,
};

describe('JSON schema conversion', () => {
  it('every LLM output schema converts to JSON Schema for the Antigravity fallback', () => {
    const failures: string[] = [];
    for (const [name, schema] of Object.entries(schemas)) {
      try {
        z.toJSONSchema(schema);
      } catch (error) {
        failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
