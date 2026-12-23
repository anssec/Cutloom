import path from 'node:path';
import { loadMountedEnvFile } from './env';

loadMountedEnvFile();

export interface WorkerConfig {
  dataDir: string;
  deepseekApiKey: string;
  deepseekBaseUrl: string;
  deepseekModel: string;
  whisperModel: string;
  whisperPython: string;
  ytdlpPath: string;
  voicePython: string;
  voiceReference: string;
  voiceReferenceHi: string;
  pollMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const dataDir = env.DATA_DIR ?? path.resolve(process.cwd(), '../../data');
  return {
    dataDir,
    deepseekApiKey: env.DEEPSEEK_API_KEY ?? '',
    deepseekBaseUrl: env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com',
    deepseekModel: env.DEEPSEEK_MODEL ?? 'deepseek-chat',
    whisperModel: env.WHISPER_MODEL ?? 'small',
    whisperPython: env.WHISPER_PYTHON ?? 'python3',
    ytdlpPath: env.YTDLP_PATH ?? 'yt-dlp',
    voicePython: env.VOICE_PYTHON ?? 'python3',
    voiceReference: env.VOICE_REFERENCE ?? path.join(dataDir, 'voices/owner/reference.wav'),
    voiceReferenceHi: env.VOICE_REFERENCE_HI ?? path.join(dataDir, 'voices/owner/reference-hi.wav'),
    pollMs: Number(env.WORKER_POLL_MS ?? 2000),
  };
}
