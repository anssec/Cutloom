import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TopicScript, Transcript } from '@video-workflow/core/domain';
import { renderTopicVideoAss } from '../src/media/topicRender';
import { probeMedia } from '../src/tools/ffprobe';

function ffmpegPath(): string {
  return process.env.FFMPEG_PATH ?? 'ffmpeg';
}

function hasFfmpegWithAss(): boolean {
  try {
    const version = spawnSync(ffmpegPath(), ['-version'], { encoding: 'utf8' });
    if (version.status !== 0) return false;
    const filters = spawnSync(ffmpegPath(), ['-hide_banner', '-filters'], { encoding: 'utf8' });
    return /\bass\b/.test(filters.stdout);
  } catch {
    return false;
  }
}

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const script: TopicScript = {
  title: 'Free AI tools for creators',
  hook: 'You do not need a big budget.',
  scenes: [
    { narration: 'Start with a free script tool today.', onScreenText: 'Script first' },
    { narration: 'Then generate a voiceover in seconds.', onScreenText: 'Voiceover' },
  ],
  cta: 'Follow for more.',
  titleOptions: [],
};

const transcript: Transcript = {
  language: 'en',
  text: 'You do not need a big budget. Start with a free script tool today. Then generate a voiceover in seconds. Follow for more.',
  words: [
    { start: 0, end: 0.4, text: 'You' },
    { start: 0.4, end: 0.8, text: 'do' },
    { start: 0.8, end: 1.2, text: 'not' },
    { start: 1.2, end: 1.6, text: 'need' },
    { start: 1.6, end: 2.0, text: 'a' },
    { start: 2.0, end: 2.4, text: 'big' },
    { start: 2.4, end: 2.8, text: 'budget.' },
  ],
};

describe.skipIf(!hasFfmpegWithAss())('renderTopicVideo (ffmpeg)', () => {
  it('renders a motion-graphics topic video with animated ASS graphics, captions and audio', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vw-topic-render-'));
    dirs.push(dir);
    const voiceoverPath = join(dir, 'voiceover.wav');
    execFileSync(
      ffmpegPath(),
      ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-ar', '24000', '-ac', '1', voiceoverPath],
      { stdio: 'ignore' },
    );
    const outputPath = join(dir, 'out.mp4');
    const workDir = join(dir, 'work');
    const result = await renderTopicVideoAss({
      script,
      voiceoverPath,
      transcript,
      captions: [{ startSec: 0, endSec: 3, text: 'You do not need a big budget.' }],
      format: 'short',
      outputPath,
      workDir,
    });
    expect(existsSync(outputPath)).toBe(true);
    const ass = readFileSync(result.captionsPath, 'utf8');
    expect(ass).toContain('Style: Graphics,');
    expect(ass).toContain('\\p1');
    expect(ass).toContain('\\move(');
    expect(ass.replace(/\{[^}]*\}/g, '')).toContain('You do not need a big budget.');
    const info = await probeMedia(outputPath);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.width).toBe(1080);
    expect(info.height).toBe(1920);
    expect(Math.abs(result.durationSec - 3)).toBeLessThan(1);
  }, 120_000);
});
