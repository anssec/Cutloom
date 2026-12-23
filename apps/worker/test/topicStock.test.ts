import { describe, expect, it } from 'vitest';
import type { TopicScript } from '@video-workflow/core/domain';
import { buildTopicChapters } from '../src/media/topicGraphics';
import { buildTopicStockHtml } from '../src/media/topicStock';

const script: TopicScript = {
  title: 'AI made hacking cheap',
  hook: 'AI made hacking cheap.',
  scenes: [
    {
      narration: 'Fake emails. Fake calls. Fake login pages.',
      onScreenText: 'AI attacks are cheap',
      keyPoints: ['Fake emails', 'Fake calls', 'Fake login pages'],
      stat: { value: '3x', label: 'cheaper attacks' },
      stockQuery: 'phishing email laptop',
    },
    {
      narration: 'Keep cash at home. UPI can fail. Accounts can lock.',
      onScreenText: 'Keep cash at home',
      keyPoints: ['Small cash stash', 'UPI backup'],
      stockQuery: 'indian rupee cash',
    },
    {
      narration: 'Check your router. Install the latest firmware.',
      onScreenText: 'Check your router',
      keyPoints: ['Install firmware update'],
      stockQuery: 'wifi router',
    },
  ],
  cta: 'Stay safe online.',
  titleOptions: [],
};

function build(overrides: Partial<Parameters<typeof buildTopicStockHtml>[0]> = {}) {
  const durationSec = overrides.durationSec ?? 16.37;
  const chapters = overrides.chapters ?? buildTopicChapters(script, durationSec);
  return buildTopicStockHtml({
    script,
    captions: [
      { startSec: 0, endSec: 1.5, text: 'AI made hacking cheap' },
      { startSec: 1.6, endSec: 3.8, text: 'Fake emails. Fake calls.' },
      { startSec: 3.8, endSec: 6, text: 'Keep cash at home.' },
    ],
    chapters,
    images: chapters.map((_, index) => (index === 2 ? null : `assets/img/ch-${index}.jpg`)),
    format: 'short',
    width: 1080,
    height: 1920,
    durationSec,
    ...overrides,
  });
}

describe('stock-photo topic composition', () => {
  it('creates a timed root composition with photo clips, fallback card and timeline registry', () => {
    const html = build();
    expect(html).toContain('data-composition-id="main"');
    expect(html).toContain('data-width="1080"');
    expect(html).toContain('data-height="1920"');
    expect(html).toContain('data-duration="16.370"');
    expect(html).toContain('class="clip photo" id="img-0"');
    expect(html).toContain('src="assets/img/ch-0.jpg"');
    expect(html).toContain('class="clip photo fallback" id="img-2"');
    expect(html).toContain('class="clip scrim" id="scrim-0"');
    expect(html).toContain("window.__timelines['main'] = tl;");
    expect(html).toContain('gsap.timeline({ paused: true })');
    expect(html).toContain('assets/vendor/gsap.min.js');
    expect(html).toContain("url('assets/fonts/Poppins-ExtraBold.ttf')");
    expect(html).toContain("url('assets/fonts/NotoSansDevanagari-Bold.ttf')");
    expect(html).toContain('id="progress-fill"');
  });

  it('renders chapters with headlines, English key points, stats and chapter counters', () => {
    const html = build();
    const visibleText = html
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    expect(html).toContain('id="b-0"');
    expect(visibleText).toContain('AI attacks are cheap');
    expect(html).toContain('Fake emails');
    expect(html).toContain('Fake calls');
    expect(html).toContain('Fake login pages');
    expect(html).toContain('3x');
    expect(html).toContain('cheaper attacks');
    expect(visibleText).toContain('Keep cash at home');
    expect(html).toContain('Install firmware update');
    expect(html).toContain('INTRO');
    expect(html).toContain('SCENE 1 / 3');
    expect(html).toContain('NEXT STEP');
    expect(html).toContain('id="counter-0"');
  });

  it('renders word-highlighted captions and the Ken Burns animation for photos', () => {
    const html = build();
    expect(html).toContain('id="cap-0"');
    expect(html).toContain('id="cw-0-0"');
    expect(html).toContain('data-track-kind="captions"');
    expect(html).toContain("tl.fromTo('#img-0', { scale: 1.02 }, { scale: 1.12");
    expect(html).toContain("tl.to('#cw-0-0 .lit', { opacity: 1");
    expect(html).toContain("tl.fromTo('#hl-0 .hl:nth-child(1)'");
  });

  it('escapes text from the script before placing it in the HTML', () => {
    const evil: TopicScript = {
      ...script,
      scenes: [{ narration: 'x', onScreenText: '<script>alert(1)</script>', keyPoints: ['<b>point</b>'] }],
    };
    const chapters = buildTopicChapters(evil, 10);
    const html = build({
      script: evil,
      chapters,
      durationSec: 10,
      images: chapters.map(() => 'assets/img/ch-0.jpg'),
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;point&lt;/b&gt;');
  });

  it('produces a long 16:9 canvas composition with format-aware layout', () => {
    const html = build({ format: 'long', width: 1920, height: 1080 });
    expect(html).toContain('class="format-long"');
    expect(html).toContain('data-width="1920"');
    expect(html).toContain('data-height="1080"');
    expect(html).toContain('max-width: 1180px');
  });
});
