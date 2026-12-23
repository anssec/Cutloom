import { describe, expect, it } from 'vitest';
import { instagramMetadataSchema, metadataSchemaFor, youtubeMetadataSchema } from '../src/domain/metadata';

const validYoutube = { title: 'My video', description: 'A description', tags: ['one', 'two'] };
const validInstagram = { caption: 'My caption', hashtags: ['#one', '#two'] };

describe('youtubeMetadataSchema', () => {
  it('accepts valid metadata', () => {
    expect(youtubeMetadataSchema.safeParse(validYoutube).success).toBe(true);
  });
  it('rejects too-long title, description and tags', () => {
    expect(youtubeMetadataSchema.safeParse({ ...validYoutube, title: 't'.repeat(101) }).success).toBe(false);
    expect(youtubeMetadataSchema.safeParse({ ...validYoutube, title: '' }).success).toBe(false);
    expect(youtubeMetadataSchema.safeParse({ ...validYoutube, description: 'd'.repeat(5001) }).success).toBe(false);
    expect(youtubeMetadataSchema.safeParse({ ...validYoutube, tags: Array(31).fill('tag') }).success).toBe(false);
    expect(youtubeMetadataSchema.safeParse({ ...validYoutube, tags: ['t'.repeat(61)] }).success).toBe(false);
    expect(youtubeMetadataSchema.safeParse({ ...validYoutube, tags: Array(20).fill('t'.repeat(30)) }).success).toBe(false);
  });
});

describe('instagramMetadataSchema', () => {
  it('accepts valid metadata', () => {
    expect(instagramMetadataSchema.safeParse(validInstagram).success).toBe(true);
  });
  it('rejects too-long caption and invalid hashtags', () => {
    expect(instagramMetadataSchema.safeParse({ ...validInstagram, caption: 'c'.repeat(2201) }).success).toBe(false);
    expect(instagramMetadataSchema.safeParse({ ...validInstagram, caption: '' }).success).toBe(false);
    expect(instagramMetadataSchema.safeParse({ ...validInstagram, hashtags: ['no-hash'] }).success).toBe(false);
    expect(instagramMetadataSchema.safeParse({ ...validInstagram, hashtags: ['#a b'] }).success).toBe(false);
    expect(instagramMetadataSchema.safeParse({ ...validInstagram, hashtags: Array(31).fill('#x') }).success).toBe(false);
  });
});

describe('metadataSchemaFor', () => {
  it('selects by platform', () => {
    expect(metadataSchemaFor('youtube')).toBe(youtubeMetadataSchema);
    expect(metadataSchemaFor('instagram')).toBe(instagramMetadataSchema);
  });
});
