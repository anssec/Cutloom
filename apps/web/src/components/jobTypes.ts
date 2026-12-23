import type { JobState } from '@video-workflow/core/domain';

export interface ApiJob {
  id: string;
  mode: string;
  format: 'short' | 'long';
  targetDurationSec: number;
  state: JobState;
  error: string | null;
  cancelRequested: boolean;
  currentVideoVersion: number;
  selectedVideoVersion?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiEvent {
  id: number;
  at: string;
  type: string;
  message: string;
}

export interface ApiFeedback {
  id: number;
  target: string;
  text: string;
  action: string;
  createdAt: string;
}

export interface ApiVersion {
  id: number;
  kind: string;
  target: string;
  number: number;
  payload: unknown;
  createdBy: string;
  createdAt: string;
  mediaUrl?: string;
}

export interface ApiJobDetail {
  job: ApiJob;
  events: ApiEvent[];
  feedback: ApiFeedback[];
  assets: unknown[];
  versions: ApiVersion[];
  derivedCaptions?: CaptionTrack;
  workerAlive?: boolean;
}

export interface VideoVersion {
  id: number;
  number: number;
  mediaUrl: string;
  durationSec?: number;
  clipIndex?: number;
  title?: string;
  hookText?: string;
  reason?: string;
  score?: number;
  planVersion?: number;
  multiClip?: boolean;
}

export interface ActionBody {
  action: string;
  feedback?: string;
  clipNumber?: number;
  subtopicIndex?: number;
  script?: unknown;
  captions?: unknown;
  platform?: 'youtube' | 'instagram';
  metadata?: unknown;
}

export interface CaptionCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface CaptionTrack {
  language?: string;
  cues: CaptionCue[];
}

export interface Subtopic {
  title: string;
  angle: string;
  hook: string;
  whyTrending: string;
  sourceUrls: string[];
}

export interface TopicScriptScene {
  narration: string;
  onScreenText: string;
  keyPoints?: string[];
  stat?: { value: string; label: string };
  stockQuery?: string;
  visualPrompt?: string;
}

export interface ScriptReview {
  summary: string;
  corrections: string[];
}

export interface TopicScript {
  title: string;
  hook: string;
  scenes: TopicScriptScene[];
  cta: string;
  titleOptions: string[];
  review?: ScriptReview;
}

export type RunAction = (body: ActionBody) => Promise<boolean>;

export interface YoutubeMetadata {
  title: string;
  description: string;
  tags: string[];
}

export interface InstagramMetadata {
  caption: string;
  hashtags: string[];
}

export const MODE_LABELS: Record<string, string> = {
  url: 'Link',
  upload: 'Uploaded video',
  topic: 'Topic',
};

export const FORMAT_LABELS: Record<string, string> = {
  short: 'Short 9:16',
  long: 'Long 16:9',
};

export const STATE_LABELS: Record<string, string> = {
  queued: 'Queued',
  ingesting: 'Downloading / importing',
  transcribing: 'Transcribing',
  researching: 'Researching trending subtopics',
  awaiting_subtopic: 'Choose a subtopic',
  planning: 'Planning the edit',
  awaiting_script_approval: 'Waiting for script approval',
  awaiting_voiceover: 'Waiting for voiceover',
  preparing_assets: 'Generating voiceover and assets',
  rendering: 'Rendering',
  awaiting_video_review: 'Ready for video review',
  generating_reel: 'Generating Reel',
  awaiting_reel_review: 'Ready for Reel review',
  generating_metadata: 'Writing title and description',
  awaiting_metadata_review: 'Ready for title/description review',
  awaiting_upload_approval: 'Ready to publish',
  uploading: 'Uploading',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const PROCESSING_STATES: readonly JobState[] = [
  'queued',
  'ingesting',
  'transcribing',
  'researching',
  'planning',
  'preparing_assets',
  'rendering',
  'generating_reel',
  'generating_metadata',
  'uploading',
];

export function isProcessing(state: JobState): boolean {
  return PROCESSING_STATES.includes(state);
}

export function getVideoVersions(detail: ApiJobDetail): VideoVersion[] {
  const versions = detail.versions
    .filter((version) => version.kind === 'video' && typeof version.mediaUrl === 'string')
    .map((version) => {
      const payload = version.payload as {
        durationSec?: number;
        clipIndex?: number;
        clipTitle?: string;
        hookText?: string;
        reason?: string;
        score?: number;
        planVersion?: number;
        multiClip?: boolean;
      } | null;
      return {
        id: version.id,
        number: version.number,
        mediaUrl: version.mediaUrl!,
        ...(typeof payload?.durationSec === 'number' ? { durationSec: payload.durationSec } : {}),
        ...(typeof payload?.clipIndex === 'number' ? { clipIndex: payload.clipIndex } : {}),
        ...(typeof payload?.clipTitle === 'string' ? { title: payload.clipTitle } : {}),
        ...(typeof payload?.hookText === 'string' ? { hookText: payload.hookText } : {}),
        ...(typeof payload?.reason === 'string' ? { reason: payload.reason } : {}),
        ...(typeof payload?.score === 'number' ? { score: payload.score } : {}),
        ...(typeof payload?.planVersion === 'number' ? { planVersion: payload.planVersion } : {}),
        ...(payload?.multiClip === true ? { multiClip: true } : {}),
      };
    });
  const multiClipVersions = versions.filter((version) => version.multiClip);
  if (multiClipVersions.length > 0) {
    const latestPlan = Math.max(...multiClipVersions.map((version) => version.planVersion ?? 0));
    return multiClipVersions
      .filter((version) => (version.planVersion ?? 0) === latestPlan)
      .sort((a, b) => a.number - b.number);
  }
  return versions.sort((a, b) => b.number - a.number);
}

export function getLatestMetadataVersion(detail: ApiJobDetail, target: 'youtube' | 'instagram'): ApiVersion | null {
  const versions = detail.versions
    .filter((version) => version.kind === 'metadata' && version.target === target)
    .sort((a, b) => b.number - a.number);
  return versions[0] ?? null;
}

export function asYoutubeMetadata(payload: unknown): YoutubeMetadata | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as Record<string, unknown>;
  if (typeof value.title !== 'string' || typeof value.description !== 'string' || !Array.isArray(value.tags)) {
    return null;
  }
  return {
    title: value.title,
    description: value.description,
    tags: value.tags.filter((tag): tag is string => typeof tag === 'string'),
  };
}

export function asInstagramMetadata(payload: unknown): InstagramMetadata | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as Record<string, unknown>;
  if (typeof value.caption !== 'string' || !Array.isArray(value.hashtags)) return null;
  return {
    caption: value.caption,
    hashtags: value.hashtags.filter((tag): tag is string => typeof tag === 'string'),
  };
}

export function metadataSummary(detail: ApiJobDetail): string {
  const lines: string[] = [];
  const youtube = getLatestMetadataVersion(detail, 'youtube');
  const instagram = getLatestMetadataVersion(detail, 'instagram');
  const yt = asYoutubeMetadata(youtube?.payload);
  if (yt) {
    lines.push('YouTube title:', yt.title, '', 'YouTube description:', yt.description, '', `YouTube tags: ${yt.tags.join(', ')}`, '');
  }
  const ig = asInstagramMetadata(instagram?.payload);
  if (ig) {
    lines.push('Instagram caption:', ig.caption, '', `Instagram hashtags: ${ig.hashtags.join(' ')}`);
  }
  return lines.join('\n').trim();
}

function asSubtopic(value: unknown): Subtopic | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (typeof item.title !== 'string' || typeof item.angle !== 'string' || typeof item.hook !== 'string') return null;
  if (typeof item.whyTrending !== 'string') return null;
  return {
    title: item.title,
    angle: item.angle,
    hook: item.hook,
    whyTrending: item.whyTrending,
    sourceUrls: Array.isArray(item.sourceUrls) ? item.sourceUrls.filter((url): url is string => typeof url === 'string') : [],
  };
}

export function getLatestSubtopicIdeas(detail: ApiJobDetail): Subtopic[] {
  const version = detail.versions
    .filter((item) => item.kind === 'subtopics')
    .sort((a, b) => b.number - a.number)[0];
  if (!version) return [];
  const payload = version.payload as { subtopics?: unknown } | null;
  if (!payload || !Array.isArray(payload.subtopics)) return [];
  return payload.subtopics.map(asSubtopic).filter((item): item is Subtopic => item !== null);
}

export function getLatestCaptionVersion(
  detail: ApiJobDetail,
): { versionId: number; number: number; track: CaptionTrack } | null {
  const version = detail.versions
    .filter((item) => item.kind === 'captions')
    .sort((a, b) => b.number - a.number)[0];
  if (!version) {
    if (detail.derivedCaptions && detail.derivedCaptions.cues.length > 0) {
      return { versionId: 0, number: 0, track: detail.derivedCaptions };
    }
    return null;
  }
  const payload = version.payload as { language?: unknown; cues?: unknown } | null;
  if (!payload || !Array.isArray(payload.cues)) return null;
  const cues: CaptionCue[] = [];
  for (const raw of payload.cues) {
    if (!raw || typeof raw !== 'object') continue;
    const cue = raw as Record<string, unknown>;
    if (typeof cue.startSec !== 'number' || typeof cue.endSec !== 'number' || typeof cue.text !== 'string') {
      continue;
    }
    cues.push({ startSec: cue.startSec, endSec: cue.endSec, text: cue.text });
  }
  if (cues.length === 0) return null;
  return {
    versionId: version.id,
    number: version.number,
    track: {
      ...(typeof payload.language === 'string' ? { language: payload.language } : {}),
      cues,
    },
  };
}

export function getLatestScriptVersion(detail: ApiJobDetail): { version: ApiVersion; script: TopicScript } | null {
  const version = detail.versions
    .filter((item) => item.kind === 'script')
    .sort((a, b) => b.number - a.number)[0];
  if (!version) return null;
  const payload = version.payload as Record<string, unknown> | null;
  if (!payload || typeof payload.title !== 'string' || typeof payload.hook !== 'string' || !Array.isArray(payload.scenes)) {
    return null;
  }
  const scenes: TopicScriptScene[] = [];
  for (const raw of payload.scenes) {
    if (!raw || typeof raw !== 'object') continue;
    const scene = raw as Record<string, unknown>;
    if (typeof scene.narration !== 'string') continue;
    scenes.push({
      narration: scene.narration,
      onScreenText: typeof scene.onScreenText === 'string' ? scene.onScreenText : '',
      ...(Array.isArray(scene.keyPoints)
        ? { keyPoints: scene.keyPoints.filter((point): point is string => typeof point === 'string') }
        : {}),
      ...(scene.stat &&
      typeof scene.stat === 'object' &&
      typeof (scene.stat as Record<string, unknown>).value === 'string' &&
      typeof (scene.stat as Record<string, unknown>).label === 'string'
        ? {
            stat: {
              value: (scene.stat as { value: string }).value,
              label: (scene.stat as { label: string }).label,
            },
          }
        : {}),
      ...(typeof scene.stockQuery === 'string' ? { stockQuery: scene.stockQuery } : {}),
      ...(typeof scene.visualPrompt === 'string' ? { visualPrompt: scene.visualPrompt } : {}),
    });
  }
  if (scenes.length === 0) return null;
  return {
    version,
    script: {
      title: payload.title,
      hook: payload.hook,
      scenes,
      cta: typeof payload.cta === 'string' ? payload.cta : '',
      titleOptions: Array.isArray(payload.titleOptions)
        ? payload.titleOptions.filter((title): title is string => typeof title === 'string')
        : [],
      ...(payload.review &&
      typeof payload.review === 'object' &&
      typeof (payload.review as Record<string, unknown>).summary === 'string'
        ? {
            review: {
              summary: (payload.review as { summary: string }).summary,
              corrections: Array.isArray((payload.review as { corrections?: unknown }).corrections)
                ? ((payload.review as { corrections: unknown[] }).corrections).filter(
                    (item): item is string => typeof item === 'string',
                  )
                : [],
            },
          }
        : {}),
    },
  };
}
