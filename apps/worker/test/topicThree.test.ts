import { describe, expect, it } from 'vitest';
import type { TopicScript } from '@video-workflow/core/domain';
import { buildTopicChapters } from '../src/media/topicGraphics';
import { buildTopicThreeHtml } from '../src/media/topicThree';

const script: TopicScript = {
  title: 'AI made hacking cheap',
  hook: 'AI made hacking cheap.',
  scenes: [
    {
      narration: 'Fake emails. Fake calls. Fake login pages.',
      onScreenText: 'AI attacks are cheap',
      keyPoints: ['Fake emails', 'Fake calls', 'Fake login pages'],
      stat: { value: '3x', label: 'cheaper attacks' },
    },
    {
      narration: 'Keep cash at home. UPI can fail. Accounts can lock.',
      onScreenText: 'Keep cash at home',
      keyPoints: ['Small cash stash', 'UPI backup'],
    },
    {
      narration: 'Move off passwords. Use a passkey.',
      onScreenText: 'Move off passwords',
      keyPoints: ['Passkey login'],
    },
    {
      narration: 'Check your router. Install the latest firmware.',
      onScreenText: 'Check your router',
      keyPoints: ['Install firmware update'],
    },
  ],
  cta: 'Stay safe online.',
  titleOptions: [],
};

function build(overrides: Partial<Parameters<typeof buildTopicThreeHtml>[0]> = {}) {
  const durationSec = overrides.durationSec ?? 16.37;
  return buildTopicThreeHtml({
    script,
    captions: [
      { startSec: 0, endSec: 1.5, text: 'AI made hacking cheap' },
      { startSec: 1.6, endSec: 3.8, text: 'Fake emails. Fake calls.' },
      { startSec: 3.8, endSec: 6, text: 'Keep cash at home.' },
    ],
    chapters: buildTopicChapters(script, durationSec),
    format: 'short',
    width: 1080,
    height: 1920,
    durationSec,
    ...overrides,
  });
}

describe('Three.js topic composition', () => {
  it('creates a root composition with a WebGL canvas, local Three.js import map and timeline registry', () => {
    const html = build();
    expect(html).toContain('data-composition-id="main"');
    expect(html).toContain('id="gl-canvas"');
    expect(html).toContain('type="importmap"');
    expect(html).toContain('assets/vendor/three.module.min.js');
    expect(html).toContain('type="module" src="./assets/render.js"');
    expect(html).toContain('window.__TOPIC_3D_DATA__');
    expect(html).toContain('window.__timelines[\'main\'] = tl;');
    expect(html).toContain('gsap.timeline({ paused: true })');
    expect(html).toContain('data-layout-allow-overlap');
  });

  it('passes chapter themes and timing to the 3D scene and renders English points and stats', () => {
    const html = build();
    const dataMatch = html.match(/window\.__TOPIC_3D_DATA__ = (\{[\s\S]*?\});/);
    expect(dataMatch).not.toBeNull();
    const data = JSON.parse(dataMatch![1]!) as {
      duration: number;
      chapters: Array<{ kind: string; theme: string; start: number; end: number }>;
    };
    expect(data.duration).toBeCloseTo(16.37, 2);
    expect(data.chapters.map((chapter) => chapter.kind)).toEqual([
      'hook',
      'scene',
      'scene',
      'scene',
      'scene',
      'cta',
    ]);
    expect(data.chapters.every((chapter) => typeof chapter.theme === 'string' && chapter.theme.length > 0)).toBe(true);
    expect(data.chapters[0]!.start).toBe(0);
    expect(data.chapters[2]!.start).toBeGreaterThan(data.chapters[1]!.start);
    expect(html).toContain('3x');
    expect(html).toContain('cheaper attacks');
    expect(html).toContain('Fake emails');
    expect(html).toContain('Install firmware update');
    expect(html).not.toContain('class="topbar"');
    expect(html).not.toContain('class="hero"');
  });

  it('does not derive duplicate point cards from narration when keyPoints are missing', () => {
    const legacy: TopicScript = {
      ...script,
      scenes: [
        { narration: 'First important sentence here. Second important sentence here.', onScreenText: 'Legacy scene' },
      ],
    };
    const html = build({ script: legacy, chapters: buildTopicChapters(legacy, 10), durationSec: 10 });
    const visibleText = html
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    expect(visibleText).toContain('Legacy scene');
    expect(visibleText).not.toContain('First important sentence here');
    expect(html).not.toContain('class="points"');
    expect(html).not.toContain('id="pt-');
  });

  it('produces a long 16:9 canvas composition with format-aware overlay classes', () => {
    const html = build({ format: 'long', width: 1920, height: 1080 });
    expect(html).toContain('class="format-long"');
    expect(html).toContain('data-width="1920"');
    expect(html).toContain('data-height="1080"');
    expect(html).toContain('bottom: 42px');
  });

  it('escapes a script title containing a closing script tag inside the 3D data payload', () => {
    const unsafe: TopicScript = { ...script, title: 'Title </script><script>alert(1)</script>' };
    const html = build({ script: unsafe, chapters: buildTopicChapters(unsafe, 10), durationSec: 10 });
    expect(html.match(/<\/script>/gi)?.length).toBeGreaterThanOrEqual(3);
    expect(html).not.toContain('Title </script><script>alert(1)</script>');
    expect(html).toContain('&lt;/script&gt;');
  });
});
