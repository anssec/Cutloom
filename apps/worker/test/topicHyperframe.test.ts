import { describe, expect, it } from 'vitest';
import type { TopicScript } from '@video-workflow/core/domain';
import { buildTopicHyperframeHtml } from '../src/media/topicHyperframe';

const script: TopicScript = {
  title: 'Why the Blue LED Took 30 Years',
  hook: 'Red and green LEDs existed for decades, but blue was almost impossible.',
  scenes: [
    {
      narration: 'Making blue light took almost thirty years. Researchers failed again and again.',
      onScreenText: 'Blue was impossible',
      keyPoints: ['Red: 1962', 'Green: 1968', 'Blue: missing'],
      stat: { value: '30 yrs', label: 'to make blue LEDs work' },
    },
    {
      narration: 'Shuji Nakamura found the answer in gallium nitride.',
      onScreenText: 'Gallium nitride',
      keyPoints: ['Hard to grow', 'Needs a special reactor'],
    },
  ],
  cta: 'Which invention should I explain next? Comment below.',
  titleOptions: [],
};

function build(overrides: Partial<Parameters<typeof buildTopicHyperframeHtml>[0]> = {}) {
  return buildTopicHyperframeHtml({
    script,
    captions: [
      { startSec: 0, endSec: 1.5, text: 'blue was impossible' },
      { startSec: 1.5, endSec: 3, text: 'gallium nitride' },
    ],
    format: 'short',
    width: 1080,
    height: 1920,
    durationSec: 12,
    topic: 'blue led',
    ...overrides,
  });
}

describe('HyperFrames topic composition', () => {
  it('creates a valid root composition with local fonts and the timeline registry', () => {
    const html = build();
    expect(html).toContain('data-composition-id="main"');
    expect(html).toContain('data-width="1080"');
    expect(html).toContain('data-height="1920"');
    expect(html).toContain('data-duration="12.000"');
    expect(html).toContain("window.__timelines['main'] = tl;");
    expect(html).toContain("font-family: 'Poppins'");
    expect(html).toContain("font-family: 'Noto Sans Devanagari'");
    expect(html).toContain('gsap.timeline({ paused: true })');
  });

  it('renders chapter cards, stat cards, key points and captions from the script', () => {
    const html = build();
    const visibleText = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(visibleText).toContain('Blue was impossible');
    expect(visibleText).toContain('Gallium nitride');
    expect(visibleText).toContain('30 yrs');
    expect(html).toContain('to make blue LEDs work');
    expect(html).toContain('Red: 1962');
    expect(html).toContain('Hard to grow');
    expect(html).toContain('data-layout-allow-overlap');
    expect(html).toContain('id="cap-0"');
    expect(html).toContain('id="cw-0-0"');
    expect(html).toContain('class="word"');
  });

  it('does not turn narration sentences into duplicate point cards when an older script has no keyPoints', () => {
    const legacy: TopicScript = {
      ...script,
      scenes: [
        { narration: 'First important sentence here. Second important sentence here.', onScreenText: 'Legacy scene' },
      ],
    };
    const html = build({ script: legacy });
    const visibleText = html
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    expect(visibleText).toContain('Legacy scene');
    expect(visibleText).not.toContain('First important sentence here');
    expect(visibleText).not.toContain('Red: 1962');
  });

  it('does not include the research topic as a header in the video', () => {
    const html = build();
    expect(html).not.toContain('class="topbar"');
    expect(html).not.toContain('BLUE LED');
  });

  it('produces a long 16:9 composition with safe caption positioning', () => {
    const html = build({ format: 'long', width: 1920, height: 1080 });
    expect(html).toContain('class="format-long"');
    expect(html).toContain('data-width="1920"');
    expect(html).toContain('data-height="1080"');
    expect(html).toContain('bottom: 64px');
  });
});
