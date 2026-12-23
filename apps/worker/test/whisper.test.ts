import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildTranscribeArgs, parseTranscriptJson, transcribeAudio } from '../src/tools/whisper';
import type { runCommand } from '../src/tools/exec';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const valid = JSON.stringify({ language: 'en', text: 'hi', words: [{ start: 0, end: 0.5, text: 'hi' }] });

describe('parseTranscriptJson', () => {
  it('accepts valid transcript JSON', () => {
    expect(parseTranscriptJson(valid)).toEqual({
      language: 'en',
      text: 'hi',
      words: [{ start: 0, end: 0.5, text: 'hi' }],
    });
  });
  it('rejects JSON missing fields', () => {
    expect(() => parseTranscriptJson(JSON.stringify({ language: 'en' }))).toThrow();
    expect(() => parseTranscriptJson('not json')).toThrow();
  });
});

describe('buildTranscribeArgs', () => {
  it('includes the input, output, model and cache arguments', () => {
    const args = buildTranscribeArgs('/tmp/source.wav', '/tmp/transcript.json', 'small', '/data/models/whisper');
    for (const value of ['--input', '/tmp/source.wav', '--output', '/tmp/transcript.json', '--model', 'small', '--cache-dir', '/data/models/whisper']) {
      expect(args).toContain(value);
    }
  });
});

describe('transcribeAudio', () => {
  it('converts audio, runs the helper and parses its output', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'vw-whisper-'));
    dirs.push(workDir);
    const calls: Array<{ command: string; args: string[] }> = [];
    const fakeRun: typeof runCommand = async (command, args) => {
      calls.push({ command, args });
      if (command !== 'ffmpeg') {
        const output = args[args.indexOf('--output') + 1];
        writeFileSync(output, valid);
      }
      return { stdout: '', stderr: '' };
    };
    const result = await transcribeAudio({
      sourcePath: join(workDir, 'source.mp4'),
      workDir,
      model: 'small',
      pythonBin: 'python3',
      scriptPath: '/app/tools/transcribe.py',
      cacheDir: join(workDir, 'models'),
      runCommandImpl: fakeRun,
    });
    expect(result.transcript.words).toHaveLength(1);
    expect(result.transcriptPath).toBe(join(workDir, 'transcript.json'));
    expect(calls[0]).toMatchObject({ command: 'ffmpeg' });
    expect(calls[0].args).toContain(join(workDir, 'source.wav'));
    expect(calls[1].command).toBe('python3');
    expect(calls[1].args).toContain('/app/tools/transcribe.py');
  });

  it('throws when the helper does not write its output file', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'vw-whisper-'));
    dirs.push(workDir);
    const fakeRun: typeof runCommand = async () => ({ stdout: '', stderr: '' });
    await expect(
      transcribeAudio({
        sourcePath: join(workDir, 'source.mp4'),
        workDir,
        model: 'small',
        pythonBin: 'python3',
        scriptPath: '/app/tools/transcribe.py',
        cacheDir: join(workDir, 'models'),
        runCommandImpl: fakeRun,
      }),
    ).rejects.toThrow();
  });
});
