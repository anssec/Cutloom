import { z } from 'zod';

export const youtubeMetadataSchema = z.object({
  title: z.string().min(1).max(100),
  description: z.string().min(1).max(5000),
  tags: z
    .array(z.string().min(1).max(60))
    .max(30)
    .refine((tags) => tags.join(',').length <= 500, 'Joined tags must be 500 characters or fewer'),
});

export const instagramMetadataSchema = z.object({
  caption: z.string().min(1).max(2200),
  hashtags: z.array(z.string().regex(/^#[^\s#]+$/)).max(5),
});

export type YoutubeMetadata = z.infer<typeof youtubeMetadataSchema>;
export type InstagramMetadata = z.infer<typeof instagramMetadataSchema>;
export type MetadataPlatform = 'youtube' | 'instagram';

export function metadataSchemaFor(platform: 'youtube'): typeof youtubeMetadataSchema;
export function metadataSchemaFor(platform: 'instagram'): typeof instagramMetadataSchema;
export function metadataSchemaFor(platform: MetadataPlatform): typeof youtubeMetadataSchema | typeof instagramMetadataSchema;
export function metadataSchemaFor(platform: MetadataPlatform) {
  return platform === 'youtube' ? youtubeMetadataSchema : instagramMetadataSchema;
}
