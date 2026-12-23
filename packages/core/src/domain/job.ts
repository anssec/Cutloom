export type JobMode = 'url' | 'upload' | 'topic';
export type JobFormat = 'short' | 'long';

export const JOB_STATES = [
  'queued',
  'ingesting',
  'transcribing',
  'researching',
  'awaiting_subtopic',
  'planning',
  'awaiting_script_approval',
  'awaiting_voiceover',
  'preparing_assets',
  'rendering',
  'awaiting_video_review',
  'generating_reel',
  'awaiting_reel_review',
  'generating_metadata',
  'awaiting_metadata_review',
  'awaiting_upload_approval',
  'uploading',
  'completed',
  'failed',
  'cancelled',
] as const;

export type JobState = (typeof JOB_STATES)[number];

export const PROCESSING_STATES = [
  'ingesting',
  'transcribing',
  'researching',
  'planning',
  'preparing_assets',
  'rendering',
  'generating_metadata',
] as const satisfies readonly JobState[];

export type ProcessingState = (typeof PROCESSING_STATES)[number];

export const JOB_TRANSITIONS: Record<JobState, readonly JobState[]> = {
  // A job parked in `queued` (never produced by the pipeline today, but a valid
  // state) must still be able to start or be cancelled instead of being stuck.
  queued: ['ingesting', 'transcribing', 'researching', 'planning', 'failed', 'cancelled'],
  ingesting: ['transcribing', 'failed', 'cancelled'],
  transcribing: ['planning', 'failed', 'cancelled'],
  researching: ['awaiting_subtopic', 'failed', 'cancelled'],
  awaiting_subtopic: ['planning', 'researching', 'cancelled'],
  planning: ['rendering', 'awaiting_script_approval', 'failed', 'cancelled'],
  awaiting_script_approval: ['preparing_assets', 'planning', 'cancelled'],
  awaiting_voiceover: [],
  preparing_assets: ['rendering', 'failed', 'cancelled'],
  rendering: ['awaiting_video_review', 'failed', 'cancelled'],
  awaiting_video_review: ['generating_metadata', 'planning', 'rendering', 'cancelled'],
  generating_reel: [],
  awaiting_reel_review: [],
  generating_metadata: ['awaiting_metadata_review', 'failed', 'cancelled'],
  awaiting_metadata_review: ['awaiting_upload_approval', 'generating_metadata', 'cancelled'],
  awaiting_upload_approval: ['completed', 'cancelled'],
  uploading: [],
  completed: [],
  failed: ['ingesting', 'transcribing', 'researching', 'planning', 'preparing_assets', 'rendering', 'generating_metadata', 'cancelled'],
  cancelled: [],
};

export function canTransition(from: JobState, to: JobState): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}

export function isProcessingState(state: JobState): boolean {
  return (PROCESSING_STATES as readonly JobState[]).includes(state);
}

export const TARGET_DURATION = {
  short: { min: 30, max: 90, default: 60 },
  long: { min: 300, max: 900, default: 600 },
} as const;

export const TOPIC_ANIMATED_STYLES = [
  'auto',
  'data-poster',
  'tech-blueprint',
  'clean-vector',
  'editorial-news',
  'kinetic-shorts',
] as const;
export type TopicAnimatedStyle = (typeof TOPIC_ANIMATED_STYLES)[number];

export type JobInput =
  | { url: string; tighten?: boolean }
  | { uploadId: string; fileName: string; tighten?: boolean }
  | {
      topic: string;
      language?: 'en' | 'hi';
      visualStyle?: 'stock' | 'animated';
      animatedStyle?: TopicAnimatedStyle;
      proofread?: boolean;
    };

export interface CreateJobInput {
  mode: JobMode;
  format: JobFormat;
  targetDurationSec: number;
  input: JobInput;
  presetId?: string | null;
  visualMode?: 'stock' | 'hybrid' | 'ai' | null;
  makeReel?: boolean;
  reelTargetSec?: number | null;
}

export interface Job {
  id: string;
  mode: JobMode;
  format: JobFormat;
  targetDurationSec: number;
  input: JobInput;
  presetId: string | null;
  visualMode: 'stock' | 'hybrid' | 'ai' | null;
  makeReel: boolean;
  reelTargetSec: number | null;
  state: JobState;
  stateChangedAt: string;
  error: string | null;
  errorState: JobState | null;
  cancelRequested: boolean;
  currentVideoVersion: number;
  selectedVideoVersion: number | null;
  currentReelVersion: number | null;
  tokenUsage: number;
  createdAt: string;
  updatedAt: string;
}
