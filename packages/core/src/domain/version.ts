export const VERSION_KINDS = ['script', 'voiceover', 'plan', 'video', 'reel', 'metadata', 'subtopics', 'subtopic_selection', 'captions'] as const;
export type VersionKind = (typeof VERSION_KINDS)[number];

export const ASSET_KINDS = [
  'source',
  'transcript',
  'voiceover',
  'narration',
  'stock',
  'ai_image',
  'ai_video',
  'music',
  'captions',
  'render',
  'reel',
] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const FEEDBACK_TARGETS = ['script', 'video', 'reel', 'metadata'] as const;
export type FeedbackTarget = (typeof FEEDBACK_TARGETS)[number];

export const FEEDBACK_ACTIONS = ['revise', 'regenerate'] as const;
export type FeedbackAction = (typeof FEEDBACK_ACTIONS)[number];
