import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildYtDlpArgs, downloadUrl } from '../src/tools/ytdlp';
import type { runCommand } from '../src/tools/exec';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vw-ytdlp-'));
  dirs.push(dir);
  return dir;
};

describe('buildYtDlpArgs', () => {
  it('builds the expected yt-dlp argument list', () => {
    const args = buildYtDlpArgs('https://www.youtube.com/watch?v=x', '/data/jobs/j/input');
    expect(args).toContain('--no-playlist');
    expect(args).toContain('--merge-output-format');
    expect(args).toContain('mp4');
    expect(args).toContain('--print');
    expect(args).toContain('after_move:filepath');
    expect(args).toContain('/data/jobs/j/input/source.%(ext)s');
    expect(args[args.length - 1]).toBe('https://www.youtube.com/watch?v=x');
  });
});

describe('downloadUrl', () => {
  const publicLookup: typeof import('node:dns').promises.lookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as never;

  it('returns the path printed by yt-dlp', async () => {
    const dir = tempDir();
    const file = join(dir, 'source.mp4');
    writeFileSync(file, 'video');
    const fakeRun: typeof runCommand = async () => ({ stdout: `\n${file}\n`, stderr: '' });
    const result = await downloadUrl('https://www.youtube.com/watch?v=x', dir, { runCommandImpl: fakeRun, lookupImpl: publicLookup });
    expect(result).toBe(file);
    expect(existsSync(result)).toBe(true);
  });

  it('rejects when the printed file does not exist', async () => {
    const dir = tempDir();
    const fakeRun: typeof runCommand = async () => ({ stdout: `${join(dir, 'missing.mp4')}\n`, stderr: '' });
    await expect(
      downloadUrl('https://www.youtube.com/watch?v=x', dir, { runCommandImpl: fakeRun, lookupImpl: publicLookup }),
    ).rejects.toThrow();
  });

  it('rejects a hostname that resolves to a private address before invoking yt-dlp', async () => {
    const dir = tempDir();
    const privateLookup: typeof import('node:dns').promises.lookup = (async () => [
      { address: '192.168.29.101', family: 4 },
    ]) as never;
    const fakeRun: typeof runCommand = async () => {
      throw new Error('yt-dlp must not run');
    };
    await expect(
      downloadUrl('https://internal.example.com/video', dir, { runCommandImpl: fakeRun, lookupImpl: privateLookup }),
    ).rejects.toThrow(/private|not allowed|public/i);
  });
});
