import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { probeMedia } from '../src/tools/ffprobe';
import { buildVideoFilter, escapeFilterPath, renderVideo } from '../src/media/render';

function hasFfmpegWithAss(): boolean {
  try {
    const version = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
    if (version.status !== 0) return false;
    const filters = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' });
    return /\bass\b/.test(filters.stdout);
  } catch {
    return false;
  }
}

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('video filter builder', () => {
  it('builds short crop and long pad filters', () => {
    const crop = buildVideoFilter('short', 'crop', 1080, 1920);
    expect(crop.type).toBe('vf');
    expect(crop.filter).toContain('scale=1080:1920:force_original_aspect_ratio=increase');
    expect(crop.filter).toContain('crop=1080:1920');
    const long = buildVideoFilter('long', 'crop', 1920, 1080);
    expect(long.filter).toContain('pad=1920:1080');
  });

  it('builds a blur-pad filter_complex', () => {
    const blurred = buildVideoFilter('short', 'blur_pad', 720, 1280);
    expect(blurred.type).toBe('filter_complex');
    expect(blurred.filter).toContain('boxblur');
    expect(blurred.maps).toEqual(['[v]', '0:a']);
  });

  it('escapes filter path characters', () => {
    const escaped = escapeFilterPath("/tmp/a:b'c\\d,e;f[g]");
    expect(escaped).toContain('\\:');
    expect(escaped).toContain("\\'");
    expect(escaped).toContain('\\\\');
    expect(escaped).toContain('\\,');
    expect(escaped).toContain('\\;');
    expect(escaped).toContain('\\[');
    expect(escaped).toContain('\\]');
  });
});

describe.skipIf(!hasFfmpegWithAss())('renderVideo (ffmpeg)', () => {
  it('cuts, crops to 9:16, burns captions and probes the result', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vw-render-'));
    dirs.push(dir);
    const source = join(dir, 'source.mp4');
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=1280x720:rate=30',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440',
        '-t',
        '6',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-shortest',
        source,
      ],
      { stdio: 'ignore' },
    );
    const outputPath = join(dir, 'out.mp4');
    const result = await renderVideo({
      sourcePath: source,
      segments: [
        { start: 0, end: 2, reason: 'first' },
        { start: 3, end: 4.5, reason: 'second' },
      ],
      words: [
        { start: 0.2, end: 1.5, text: 'hello' },
        { start: 3.1, end: 4.2, text: 'world' },
      ],
      format: 'short',
      aspectStrategy: 'crop',
      resolution: '720p',
      outputPath,
      workDir: join(dir, 'work'),
    });
    expect(existsSync(outputPath)).toBe(true);
    expect(existsSync(result.captionsPath)).toBe(true);
    const info = await probeMedia(outputPath);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.width).toBe(720);
    expect(info.height).toBe(1280);
    expect(Math.abs(result.durationSec - 3.5)).toBeLessThan(0.8);
  }, 120_000);
});
