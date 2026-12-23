import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand } from './exec';

export const defaultVoiceScript = fileURLToPath(new URL('../../tools/clone_voice.py', import.meta.url));

export interface VoiceoverRequest {
  text: string;
  language: 'en' | 'hi';
  outputPath: string;
  workDir: string;
  referencePath: string;
  pythonBin: string;
  scriptPath?: string;
  threads?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  runCommandImpl?: typeof runCommand;
}

export async function synthesizeVoice(opts: VoiceoverRequest): Promise<{ outputPath: string }> {
  const runner = opts.runCommandImpl ?? runCommand;
  mkdirSync(opts.workDir, { recursive: true });
  mkdirSync(path.dirname(opts.outputPath), { recursive: true });
  const textPath = path.join(opts.workDir, 'voiceover.txt');
  writeFileSync(textPath, opts.text);
  const model = opts.language === 'hi' ? 'multilingual' : 'turbo';
  const args = [
    opts.scriptPath ?? defaultVoiceScript,
    '--text-file',
    textPath,
    '--reference',
    opts.referencePath,
    '--output',
    opts.outputPath,
    '--language',
    opts.language,
    '--model',
    model,
  ];
  await runner(opts.pythonBin, args, {
    signal: opts.signal,
    timeoutMs: opts.timeoutMs ?? 30 * 60 * 1000,
    env: { ...process.env, VOICE_THREADS: String(opts.threads ?? 4) },
  });
  if (!existsSync(opts.outputPath)) throw new Error('Voice cloning helper did not produce an audio file');
  return { outputPath: opts.outputPath };
}
