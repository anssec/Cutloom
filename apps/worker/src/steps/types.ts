import type { ZodType } from 'zod';
import type { probeMedia } from '../tools/ffprobe';
import type { downloadUrl } from '../tools/ytdlp';
import type { transcribeAudio } from '../tools/whisper';
import type { renderVideo } from '../media/render';
import type { renderTopicVideo } from '../media/topicRender';
import type { SearchResult } from '@video-workflow/core/domain';

export interface LlmJsonClient {
  completeJson<T>(args: {
    task: string;
    system: string;
    user: string;
    schema: ZodType<T>;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<{
    data: T;
    usage: { promptTokens: number; completionTokens: number };
    provider?: string;
    model?: string;
  }>;
}

export interface StepConfig {
  whisperModel: string;
  whisperPython: string;
  transcribeScript: string;
  dataDir?: string;
}

export interface StepDeps {
  probeMedia: typeof probeMedia;
  downloadUrl: typeof downloadUrl;
  transcribeAudio: typeof transcribeAudio;
  renderVideo: typeof renderVideo;
  renderTopicVideo?: typeof renderTopicVideo;
  searchWeb?: (query: string, opts?: { limit?: number; signal?: AbortSignal }) => Promise<SearchResult[]>;
  synthesizeVoice?: (args: {
    text: string;
    language: 'en' | 'hi';
    outputPath: string;
    workDir: string;
    signal?: AbortSignal;
  }) => Promise<{ outputPath: string }>;
  llm: LlmJsonClient;
  config: StepConfig;
}
