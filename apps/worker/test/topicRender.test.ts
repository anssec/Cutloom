import { describe, expect, it } from 'vitest';
import { buildSceneTitleCues, buildTopicAss } from '../src/media/topicRender';
import { buildTopicChapters, buildTopicMotionAss, iconThemeFor } from '../src/media/topicGraphics';
import type { TopicScript } from '@video-workflow/core/domain';

const script: TopicScript = {
  title: 'Test video',
  hook: 'Hook',
  scenes: [
    { narration: 'First scene narration here.', onScreenText: 'First title' },
    { narration: 'Second scene narration is a little longer than the first one.', onScreenText: 'Second title' },
  ],
  cta: 'Follow for more',
  titleOptions: [],
};

describe('topic motion-graphics layout', () => {
  it('distributes scene title cues across the voiceover duration', () => {
    const cues = buildSceneTitleCues(script, 30);
    expect(cues).toHaveLength(2);
    expect(cues[0].startSec).toBe(0);
    expect(cues[0].endSec).toBeGreaterThan(5);
    expect(cues[1].endSec).toBeCloseTo(30, 5);
  });

  it('builds ASS with title and caption styles and dialogue events', () => {
    const ass = buildTopicAss(
      script,
      [{ startSec: 0, endSec: 3, text: 'yeh video mein hai' }],
      [{ startSec: 0, endSec: 10, text: 'First title' }],
      { width: 1080, height: 1920 },
    );
    expect(ass).toContain('Style: Caption,');
    expect(ass).toContain('Style: Title,');
    expect(ass).toContain('Dialogue: 1,0:00:00.00,0:00:10.00,Title,,0,0,0,,First title');
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:03.00,Caption,,0,0,0,,yeh video mein hai');
  });

  it('covers the hook, every scene and the CTA in chapter timing', () => {
    const chapters = buildTopicChapters(script, 30);
    expect(chapters.map((chapter) => chapter.kind)).toEqual(['hook', 'scene', 'scene', 'cta']);
    expect(chapters[0].startSec).toBe(0);
    expect(chapters[0].title).toBe('Test video');
    expect(chapters[chapters.length - 1].endSec).toBeCloseTo(30, 5);
    expect(chapters.map((chapter) => chapter.label)).toEqual(['INTRO', 'SCENE 1 / 2', 'SCENE 2 / 2', 'NEXT STEP']);
    expect(chapters[1].startSec).toBeGreaterThan(0);
  });

  it('builds an animated graphics ASS with vector icons, motion and word highlights', () => {
    const chapters = buildTopicChapters(script, 30);
    const ass = buildTopicMotionAss(
      chapters,
      [{ startSec: 0, endSec: 3, text: 'yeh video mein hai' }],
      { width: 1080, height: 1920, durationSec: 30 },
    );
    expect(ass).toContain('Style: Caption,');
    expect(ass).toContain('Style: Title,');
    expect(ass).toContain('Style: Graphics,');
    expect(ass).toContain('\\p1');
    expect(ass).toContain('\\move(');
    expect(ass).toContain('\\t(');
    expect(ass).toContain('INTRO');
    expect(ass).toContain('SCENE 1 / 2');
    expect(ass).toContain('NEXT STEP');
    expect(ass).toContain('\\c&H'); // word highlight / accent colour tags
    expect(ass.split('\n').filter((line) => line.startsWith('Dialogue: 9,')).length).toBe(4);
  });

  it('picks themed icons and accents from scene text', () => {
    expect(iconThemeFor('Keep cash at home')).toBe('money');
    expect(iconThemeFor('Check router firmware tonight')).toBe('router');
    expect(iconThemeFor('Comment ROUTER below')).toBe('chat');
    expect(iconThemeFor('Move off passwords')).toBe('key');
  });

  it('prefers the on-screen title when the narration mentions another theme', () => {
    const titlesFirst: TopicScript = {
      ...script,
      scenes: [
        {
          narration: 'Network down, UPI fails, account locked. Keep some cash at home.',
          onScreenText: 'Keep cash at home',
        },
        {
          narration: 'Phishing mail, fake login pages, cloned voice calls.',
          onScreenText: 'AI made attacks cheap',
        },
        {
          narration: 'Security veterans explained the report.',
          onScreenText: 'BBC Future, 9 Dec',
        },
      ],
    };
    const chapters = buildTopicChapters(titlesFirst, 30);
    expect(chapters.map((chapter) => chapter.icon)).toEqual([
      'play',
      'money',
      'warning',
      'news',
      'chat',
    ]);
  });
});
