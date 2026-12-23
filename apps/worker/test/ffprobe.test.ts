import { describe, expect, it } from 'vitest';
import { parseProbeOutput } from '../src/tools/ffprobe';

const withAudio = JSON.stringify({
  streams: [
    {
      codec_type: 'video',
      width: 1920,
      height: 1080,
      avg_frame_rate: '30000/1001',
      r_frame_rate: '30000/1001',
    },
    { codec_type: 'audio' },
  ],
  format: { duration: '12.5' },
});

const withoutAudio = JSON.stringify({
  streams: [{ codec_type: 'video', width: 720, height: 1280, avg_frame_rate: '30/1', r_frame_rate: '30/1' }],
  format: { duration: '5' },
});

describe('parseProbeOutput', () => {
  it('reads video, audio and frame rate from ffprobe JSON', () => {
    const info = parseProbeOutput(withAudio);
    expect(info).toMatchObject({
      durationSec: 12.5,
      width: 1920,
      height: 1080,
      hasVideo: true,
      hasAudio: true,
    });
    expect(info.fps).toBeCloseTo(29.97, 2);
  });

  it('reports no audio when there is no audio stream', () => {
    const info = parseProbeOutput(withoutAudio);
    expect(info).toMatchObject({ width: 720, height: 1280, hasVideo: true, hasAudio: false, fps: 30 });
  });

  it('throws on invalid JSON', () => {
    expect(() => parseProbeOutput('not json')).toThrow();
  });
});
