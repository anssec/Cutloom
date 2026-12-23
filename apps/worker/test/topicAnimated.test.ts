import { describe, expect, it } from 'vitest';
import type { TopicScript } from '@video-workflow/core/domain';
import { buildTopicChapters } from '../src/media/topicGraphics';
import { buildTopicAnimatedHtml, resolveAnimatedStyle } from '../src/media/topicAnimated';

const script: TopicScript = {
  title: 'Carlsberg India IPO',
  hook: "Carlsberg India doesn't own half the breweries making its beer.",
  scenes: [
    {
      narration: 'Carlsberg owns 7 breweries, hires 8 contract brewers, and uses 15 plants.',
      onScreenText: '7 owned, 8 hired',
      keyPoints: ['7 owned breweries', '8 contract brewers', '15 plants total'],
      stat: { value: '15', label: 'plants total' },
      stockQuery: 'brewery bottling line',
    },
    {
      narration: 'The borrowed tanks belong to partners.',
      onScreenText: 'Borrowed tanks',
      keyPoints: ['Contract brewing', 'Partner facilities', 'No new plant'],
      stockQuery: 'fermentation tanks',
    },
    {
      narration: 'They serve 21 of 31 markets.',
      onScreenText: '21 of 31 markets',
      keyPoints: ['21 markets served', '10 not entered', 'Coverage map'],
    },
  ],
  cta: 'Comment BREW and I will share the rest.',
  titleOptions: [],
};

function build(overrides: Partial<Parameters<typeof buildTopicAnimatedHtml>[0]> = {}) {
  const durationSec = overrides.durationSec ?? 16.37;
  const chapters = overrides.chapters ?? buildTopicChapters(script, durationSec);
  return buildTopicAnimatedHtml({
    script,
    captions: [
      { startSec: 0, endSec: 1.5, text: 'Carlsberg India IPO' },
      { startSec: 1.6, endSec: 3.8, text: '7 owned, 8 hired' },
      { startSec: 3.8, endSec: 6, text: 'Borrowed tanks' },
    ],
    chapters,
    format: 'short',
    width: 1080,
    height: 1920,
    durationSec,
    topic: 'carlsberg india ipo',
    ...overrides,
  });
}

describe('animated topic composition', () => {
  it('creates a deterministic code-drawn composition with no photos or network assets', () => {
    const html = build();
    expect(html).toContain('data-composition-id="main"');
    expect(html).toContain('data-width="1080"');
    expect(html).toContain('data-height="1920"');
    expect(html).toContain('data-duration="16.370"');
    expect(html).toContain('assets/vendor/gsap.min.js');
    expect(html).toContain("url('assets/fonts/Poppins-ExtraBold.ttf')");
    expect(html).toContain("window.__timelines['main'] = tl;");
    expect(html).toContain('gsap.timeline({ paused: true })');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('src="http');
    expect(html).not.toContain('url(http');
  });

  it('renders headlines, stat card, numeric bars from key points and motif for hook and CTA', () => {
    const html = build();
    const visibleText = html
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    expect(html).toContain('id="b-0"');
    expect(html).toContain('id="stat-1"');
    expect(html).toContain('>15</span>');
    expect(html).toContain('plants total');
    expect(html).toContain('id="row-1-0"');
    expect(html).toContain('id="num-1-0"');
    expect(html).toContain('>7<');
    expect(html).toContain('id="num-1-1"');
    expect(html).toContain('id="bar-1-0"');
    expect(html).toContain('width:100%');
    expect(html).toContain('id="motif-0"');
    expect(html).toContain('id="motif-4"');
    expect(html).toContain('id="series-bar"');
    expect(html).toContain('id="counter-1"');
    expect(html).toContain('SCENE 1 / 3');
    expect(visibleText).toContain('Comment BREW and I will share the rest.');
  });

  it('uses equal decorative bars when key points have no leading numbers', () => {
    const html = build();
    expect(html).toContain('id="row-2-0"');
    expect(html).toContain('>01<');
    expect(html).toContain('Contract brewing');
    expect(html).toContain('>02<');
    expect(html).toContain('Coverage map');
  });

  it('animates bars, count-up numbers, captions and progress deterministically', () => {
    const html = build();
    expect(html).toContain("tl.fromTo('#bar-1-0', { scaleX: 0 }, { scaleX: 1");
    expect(html).toContain('const c = { v: 0 }; tl.to(c, { v: 7');
    expect(html).toContain("tl.fromTo('#progress-fill', { scaleX: 0 }, { scaleX: 1");
    expect(html).toContain("tl.fromTo('#hl-0 .hl:nth-child(1)'");
    expect(html).toContain("tl.to('#cw-0-0 .lit', { opacity: 1");
    expect(html).toContain('data-track-kind="captions"');
  });

  it('escapes text from the script before placing it in the HTML', () => {
    const evil: TopicScript = {
      ...script,
      scenes: [
        {
          narration: 'A much longer narration sentence so the scene keeps its own chapter in the timeline.',
          onScreenText: '<script>alert(1)</script>',
          keyPoints: ['<b>point</b>'],
        },
      ],
    };
    const chapters = buildTopicChapters(evil, 10);
    const html = build({
      script: evil,
      chapters,
      durationSec: 10,
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;point&lt;/b&gt;');
  });

  it('resolves the animated style from the content type when set to auto', () => {
    const chapters = buildTopicChapters(script, 16.37);
    expect(resolveAnimatedStyle('auto', script, chapters, 'short')).toBe('data-poster');
    const tech: TopicScript = {
      ...script,
      title: 'How AI chips work',
      hook: 'AI chips are in every phone.',
      scenes: [{ narration: 'A processor runs machine learning code.', onScreenText: 'AI chip', keyPoints: ['Neural core'] }],
      cta: 'Follow for more.',
    };
    expect(resolveAnimatedStyle('auto', tech, buildTopicChapters(tech, 12), 'short')).toBe('tech-blueprint');
    const science: TopicScript = {
      ...script,
      title: 'How vaccines train the immune system',
      hook: 'Your body remembers every virus.',
      scenes: [{ narration: 'Biology and medicine explain the immune response.', onScreenText: 'Immune memory', keyPoints: ['T cells'] }],
      cta: 'Follow for more.',
    };
    expect(resolveAnimatedStyle('auto', science, buildTopicChapters(science, 12), 'short')).toBe('clean-vector');
    const news: TopicScript = {
      ...script,
      title: 'Election results across the country',
      hook: 'The government changed after the vote.',
      scenes: [{ narration: 'Politics and policy shaped the campaign.', onScreenText: 'Election map', keyPoints: ['Seats won'] }],
      cta: 'Follow for more.',
    };
    expect(resolveAnimatedStyle('auto', news, buildTopicChapters(news, 12), 'short')).toBe('editorial-news');
    const generic: TopicScript = {
      ...script,
      title: 'A quiet morning',
      hook: 'Start slow.',
      scenes: [{ narration: 'Tea, sun and a walk.', onScreenText: 'Slow start', keyPoints: ['Tea'] }],
      cta: 'Follow for more.',
    };
    expect(resolveAnimatedStyle('auto', generic, buildTopicChapters(generic, 12), 'short')).toBe('kinetic-shorts');
    expect(resolveAnimatedStyle('auto', generic, buildTopicChapters(generic, 12), 'long')).toBe('data-poster');
    expect(resolveAnimatedStyle('editorial-news', script, chapters, 'short')).toBe('editorial-news');
  });

  it('applies the chosen animated style to the composition', () => {
    const tech = build({ style: 'tech-blueprint' });
    expect(tech).toContain('class="format-short style-tech-blueprint"');
    expect(tech).toContain('bp-corner');
    expect(tech).toContain('--grid-color: rgba(56, 189, 248, 0.16)');
    const vector = build({ style: 'clean-vector' });
    expect(vector).toContain('class="format-short style-clean-vector"');
    expect(vector).toContain('cv-blob');
    expect(vector).toContain('--paper: #15171C');
    const news = build({ style: 'editorial-news' });
    expect(news).toContain('class="format-short style-editorial-news"');
    expect(news).toContain('ed-halftone');
    expect(news).toContain('text-transform: uppercase');
    const shorts = build({ style: 'kinetic-shorts' });
    expect(shorts).toContain('class="format-short style-kinetic-shorts"');
    expect(shorts).toContain('ks-block');
    expect(shorts).toContain('--pill-bg: #F5FF3B');
  });

  it('produces a long 16:9 composition with the format class and row layout', () => {
    const html = build({ format: 'long', width: 1920, height: 1080 });
    expect(html).toContain('class="format-long style-');
    expect(html).toContain('data-width="1920"');
    expect(html).toContain('data-height="1080"');
    expect(html).toContain('.format-long .beat-inner { flex-direction: row;');
  });
});
