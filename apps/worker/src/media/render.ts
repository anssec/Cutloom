import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { EditSegment, Word } from '@video-workflow/core/domain';
import { mapCuesToSegments, mapWordsToSegments } from '@video-workflow/core/domain';
import type { JobFormat } from '@video-workflow/core/domain';
import { runCommand } from '../tools/exec';
import { probeMedia } from '../tools/ffprobe';
import type { CaptionCue } from './captions';
import { buildAss, buildCaptionCues, captionWords } from './captions';

export interface VideoFilterSpec {
  type: 'vf' | 'filter_complex';
  filter: string;
  maps: string[];
}

export function buildVideoFilter(
  format: JobFormat,
  aspectStrategy: 'crop' | 'blur_pad',
  width: number,
  height: number,
): VideoFilterSpec {
  if (format === 'long') {
    return {
      type: 'vf',
      filter: `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,format=yuv420p`,
      maps: [],
    };
  }
  if (aspectStrategy === 'blur_pad') {
    return {
      type: 'filter_complex',
      filter:
        `[0:v]split=2[bg][fg];` +
        `[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=20:2[bgblur];` +
        `[fg]scale=${width}:${height}:force_original_aspect_ratio=decrease[fgscaled];` +
        `[bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2,fps=30,format=yuv420p[v]`,
      maps: ['[v]', '0:a'],
    };
  }
  return {
    type: 'vf',
    filter: `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=30,format=yuv420p`,
    maps: [],
  };
}

export function escapeFilterPath(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/:/g, '\\:')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

export interface RenderRequest {
  sourcePath: string;
  segments: EditSegment[];
  words: Word[];
  language?: string;
  /** Owner-edited display captions in source transcript time. */
  captions?: CaptionCue[];
  format: JobFormat;
  aspectStrategy: 'crop' | 'blur_pad';
  resolution?: '1080p' | '720p';
  outputPath: string;
  workDir: string;
  signal?: AbortSignal;
}

export interface RenderDeps {
  runCommandImpl?: typeof runCommand;
  probeMediaImpl?: typeof probeMedia;
}

const DIMENSIONS = {
  short: { '1080p': { width: 1080, height: 1920 }, '720p': { width: 720, height: 1280 } },
  long: { '1080p': { width: 1920, height: 1080 }, '720p': { width: 1280, height: 720 } },
} as const;

const AUDIO_FILTER = 'aresample=48000,aformat=channel_layouts=stereo';

export async function renderVideo(
  req: RenderRequest,
  deps: RenderDeps = {},
): Promise<{ outputPath: string; durationSec: number; captionsPath: string }> {
  const run = deps.runCommandImpl ?? runCommand;
  const probe = deps.probeMediaImpl ?? probeMedia;
  const resolution = req.resolution ?? '1080p';
  const { width, height } = DIMENSIONS[req.format][resolution];
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  mkdirSync(req.workDir, { recursive: true });
  mkdirSync(path.dirname(req.outputPath), { recursive: true });

  for (let index = 0; index < req.segments.length; index++) {
    const segment = req.segments[index];
    const spec = buildVideoFilter(req.format, req.aspectStrategy, width, height);
    const args = [
      '-y',
      '-ss',
      String(segment.start),
      '-t',
      String(segment.end - segment.start),
      '-i',
      req.sourcePath,
    ];
    if (spec.type === 'filter_complex') {
      args.push('-filter_complex', spec.filter);
      for (const map of spec.maps) args.push('-map', map);
      args.push('-af', AUDIO_FILTER);
    } else {
      args.push('-vf', spec.filter, '-af', AUDIO_FILTER);
    }
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '30',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      `seg-${index}.mp4`,
    );
    await run(ffmpeg, args, { cwd: req.workDir, signal: req.signal });
  }

  const listLines = req.segments.map((_, index) => `file 'seg-${index}.mp4'`);
  const concatPath = path.join(req.workDir, 'concat.txt');
  writeFileSync(concatPath, `${listLines.join('\n')}\n`);
  await run(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', 'joined.mp4'], {
    cwd: req.workDir,
    signal: req.signal,
  });

  const mapped = mapWordsToSegments(captionWords(req.words, req.language), req.segments);
  const editedCues =
    req.captions && req.captions.length > 0
      ? mapCuesToSegments(req.captions, req.segments).cues
      : [];
  const cues = editedCues.length > 0 ? editedCues : buildCaptionCues(mapped.words);
  const captionsPath = path.join(req.workDir, 'captions.ass');
  writeFileSync(
    captionsPath,
    buildAss(cues, {
      playResX: width,
      playResY: height,
      fontSize: req.format === 'short' ? 64 : 48,
      marginV: req.format === 'short' ? 220 : 80,
    }),
  );

  const finalArgs = [
    '-y',
    '-i',
    'joined.mp4',
    '-vf',
    `ass=${escapeFilterPath(captionsPath)}`,
    '-af',
    'loudnorm=I=-14:TP=-1.5:LRA=11',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    req.outputPath,
  ];
  await run(ffmpeg, finalArgs, { cwd: req.workDir, signal: req.signal });

  if (!existsSync(req.outputPath)) throw new Error('ffmpeg did not produce the rendered video');
  const info = await probe(req.outputPath);
  return { outputPath: req.outputPath, durationSec: info.durationSec, captionsPath };
}
