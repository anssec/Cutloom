import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transcriptSchema, type Transcript } from '@video-workflow/core/domain';
import { runCommand } from './exec';

export const defaultTranscribeScript = fileURLToPath(new URL('../../tools/transcribe.py', import.meta.url));

export function parseTranscriptJson(json: string): Transcript {
  return transcriptSchema.parse(JSON.parse(json));
}

export function buildTranscribeArgs(
  inputPath: string,
  outputPath: string,
  model: string,
  cacheDir: string,
): string[] {
  return ['--input', inputPath, '--output', outputPath, '--model', model, '--cache-dir', cacheDir];
}

export interface TranscribeAudioOptions {
  sourcePath: string;
  workDir: string;
  model: string;
  pythonBin: string;
  scriptPath: string;
  cacheDir: string;
  signal?: AbortSignal;
  runCommandImpl?: typeof runCommand;
}

export async function transcribeAudio(
  opts: TranscribeAudioOptions,
): Promise<{ transcript: Transcript; transcriptPath: string }> {
  const runner = opts.runCommandImpl ?? runCommand;
  mkdirSync(opts.workDir, { recursive: true });
  const wavPath = path.join(opts.workDir, 'source.wav');
  const transcriptPath = path.join(opts.workDir, 'transcript.json');

  await runner(
    process.env.FFMPEG_PATH ?? 'ffmpeg',
    ['-y', '-i', opts.sourcePath, '-vn', '-ac', '1', '-ar', '16000', wavPath],
    { signal: opts.signal },
  );
  await runner(
    opts.pythonBin,
    [opts.scriptPath, ...buildTranscribeArgs(wavPath, transcriptPath, opts.model, opts.cacheDir)],
    { signal: opts.signal },
  );
  if (!existsSync(transcriptPath)) {
    throw new Error('Transcription helper did not produce an output file');
  }
  const transcript = parseTranscriptJson(readFileSync(transcriptPath, 'utf8'));
  return { transcript, transcriptPath };
}
