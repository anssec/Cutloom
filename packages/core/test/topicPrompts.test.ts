import { describe, expect, it } from 'vitest';
import {
  buildSubtopicPrompt,
  buildTopicScriptPrompt,
  buildTopicScriptProofreadPrompt,
  buildTopicVisualPointsPrompt,
} from '../src/prompts/topic';

describe('topic prompts', () => {
  it('asks for sourced subtopics with the search results included', () => {
    const prompt = buildSubtopicPrompt({
      topic: 'AI tools',
      format: 'short',
      targetDurationSec: 60,
      today: '2026-12-20',
      searchResults: [{ title: 'Example news', url: 'https://example.com/news', snippet: 'Something happened' }],
    });
    expect(prompt.user).toContain('AI tools');
    expect(prompt.user).toContain('https://example.com/news');
    expect(prompt.user).toContain('5 distinct');
    expect(prompt.user).toContain('"subtopics"');
  });

  it('builds a spoken script prompt with target length and Hinglish hints', () => {
    const prompt = buildTopicScriptPrompt({
      topic: 'AI tools',
      subtopic: {
        title: 'Free AI video tools',
        angle: 'How creators use them',
        hook: 'You do not need a budget',
        whyTrending: 'Creators are talking about it',
        sourceUrls: [],
      },
      format: 'short',
      targetDurationSec: 60,
      language: 'hi',
    });
    expect(prompt.user).toContain('Free AI video tools');
    expect(prompt.user).toContain('about 60 seconds');
    expect(prompt.user).toContain('Devanagari');
    expect(prompt.user).toContain('"scenes"');
    expect(prompt.user).toContain('"titleOptions"');
    expect(prompt.user).toContain('short English on-screen labels');
  });

  it('asks for a proofread with a meaning summary and a fix list before review', () => {
    const prompt = buildTopicScriptProofreadPrompt({
      language: 'en',
      format: 'short',
      script: {
        title: 'AI tools',
        hook: 'You do not need a budget.',
        scenes: [{ narration: 'Start with a free script tool today.', onScreenText: 'Script first' }],
        cta: 'Follow for more.',
        titleOptions: ['Option A'],
      },
    });
    expect(prompt.user).toContain('Proofread this video script before the creator reviews it');
    expect(prompt.user).toContain('Do not add new facts or statistics');
    expect(prompt.user).toContain('same number of scenes');
    expect(prompt.user).toContain('review.summary');
    expect(prompt.user).toContain('review.corrections');
    expect(prompt.user).toContain('patches');
    expect(prompt.user).toContain('scenes.0.narration');
    expect(prompt.user).toContain('Start with a free script tool today.');
  });

  it('asks for short English visual points without rewriting the script', () => {
    const prompt = buildTopicVisualPointsPrompt({
      language: 'hi',
      script: {
        title: 'AI hacking se pehle',
        hook: 'गर में cash रखो',
        scenes: [
          {
            narration: 'BBC Future ने यह piece छापा।',
            onScreenText: 'BBC Future',
          },
        ],
        cta: 'Comment ROUTER',
        titleOptions: [],
      },
    });
    expect(prompt.user).toContain('English');
    expect(prompt.user).toContain('Do not rewrite the narration');
    expect(prompt.user).toContain('keyPoints');
    expect(prompt.user).toContain('BBC Future ने यह piece छापा।');
    expect(prompt.user).toContain('"scenes"');
  });
});
