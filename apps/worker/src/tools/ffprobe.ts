import { runCommand } from './exec';

export interface MediaInfo {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

function toNumber(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function fractionToNumber(value: unknown): number {
  if (typeof value !== 'string' || !value) return 0;
  const [num, den] = value.split('/').map(Number);
  if (!Number.isFinite(num)) return 0;
  if (den === undefined) return num;
  if (!Number.isFinite(den) || den === 0) return 0;
  return num / den;
}

interface ProbeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
}

interface ProbeJson {
  streams?: ProbeStream[];
  format?: { duration?: string };
}

export function parseProbeOutput(json: string): MediaInfo {
  const parsed = JSON.parse(json) as ProbeJson;
  const streams = parsed.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  const durationSec = toNumber(parsed.format?.duration ?? video?.duration);
  const fps = fractionToNumber(video?.avg_frame_rate) || fractionToNumber(video?.r_frame_rate);
  return {
    durationSec,
    width: toNumber(video?.width),
    height: toNumber(video?.height),
    fps,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
  };
}

export async function probeMedia(filePath: string): Promise<MediaInfo> {
  const { stdout } = await runCommand(process.env.FFPROBE_PATH ?? 'ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  return parseProbeOutput(stdout);
}
