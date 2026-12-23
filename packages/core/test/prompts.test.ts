import { describe, expect, it } from 'vitest';
import { buildCandidateSegmentsPrompt, buildPlanHeaderPrompt } from '../src/prompts/plan';
import { buildMetadataPrompt } from '../src/prompts/metadata';
import { buildSubtopicPrompt, buildTopicScriptPrompt } from '../src/prompts/topic';

const lines = [
  { start: 10, end: 12, text: 'hello world' },
  { start: 12, end: 14, text: 'second line' },
];

describe('buildCandidateSegmentsPrompt', () => {
  it('includes window times, transcript lines, target duration and format', () => {
    const prompt = buildCandidateSegmentsPrompt({
      format: 'short',
      targetDurationSec: 30,
      sourceDurationSec: 120,
      windowStartSec: 10,
      windowEndSec: 40,
      lines,
    });
    expect(prompt.system.toLowerCase()).toContain('json');
    expect(prompt.user).toContain('hello world');
    expect(prompt.user).toContain('second line');
    expect(prompt.user).toContain('10');
    expect(prompt.user).toContain('40');
    expect(prompt.user).toContain('30');
    expect(prompt.user.toLowerCase()).toContain('short');
    expect(prompt.user).toContain('score');
    expect(prompt.user).toContain('"segments"');
  });

  it('asks for multiple separate highlights with titles when multiClip is set', () => {
    const prompt = buildCandidateSegmentsPrompt({
      format: 'short',
      targetDurationSec: 45,
      sourceDurationSec: 300,
      windowStartSec: 0,
      windowEndSec: 300,
      lines,
      multiClip: true,
      maxClips: 3,
    });
    expect(prompt.user).toContain('3');
    expect(prompt.user.toLowerCase()).toContain('highlights');
    expect(prompt.user).toContain('"title"');
    expect(prompt.user).toContain('"hookText"');
    expect(prompt.user).toContain('non-overlapping');
  });

  it('includes feedback, previous segments and the different-take instruction', () => {
    const prompt = buildCandidateSegmentsPrompt({
      format: 'long',
      targetDurationSec: 600,
      sourceDurationSec: 900,
      windowStartSec: 0,
      windowEndSec: 120,
      lines,
      feedback: 'cut faster',
      previousSegments: [{ start: 1, end: 2, reason: 'previous pick' }],
      regenerate: true,
    });
    expect(prompt.user).toContain('cut faster');
    expect(prompt.user).toContain('previous pick');
    expect(prompt.user).toMatch(/different/i);
    expect(prompt.user.toLowerCase()).toContain('long');
  });
});

describe('buildPlanHeaderPrompt', () => {
  it('asks for a different title when regenerating', () => {
    const prompt = buildPlanHeaderPrompt({
      format: 'short',
      selectedText: 'text',
      regenerate: true,
      previousTitle: 'Old title',
    });
    expect(prompt.user.toLowerCase()).toContain('different');
    expect(prompt.user).toContain('Old title');
  });

  it('asks for the title and hook using the selected transcript text', () => {
    const prompt = buildPlanHeaderPrompt({
      format: 'short',
      selectedText: 'the selected transcript text',
      feedback: 'make it punchier',
    });
    expect(prompt.user).toContain('the selected transcript text');
    expect(prompt.user).toContain('title');
    expect(prompt.user).toContain('hookText');
    expect(prompt.user).toContain('100');
    expect(prompt.user).toContain('make it punchier');
  });
});

describe('buildMetadataPrompt', () => {
  it('describes the YouTube schema and includes the selected text', () => {
    const prompt = buildMetadataPrompt({
      platform: 'youtube',
      format: 'long',
      planTitle: 'My long video',
      selectedText: 'video transcript body',
      feedback: 'better title',
      previous: { title: 'Old title', description: 'Old description', tags: [] },
    });
    expect(prompt.user).toContain('youtube');
    expect(prompt.user).toContain('video transcript body');
    expect(prompt.user).toContain('My long video');
    expect(prompt.user).toContain('Old title');
    expect(prompt.user).toContain('better title');
    expect(prompt.user).toContain('100');
    expect(prompt.user).toContain('5000');
    expect(prompt.user).toContain('tags');
  });

  it('asks for a different take when regenerating metadata', () => {
    const prompt = buildMetadataPrompt({
      platform: 'youtube',
      format: 'short',
      planTitle: 'My short',
      selectedText: 'short transcript body',
      regenerate: true,
    });
    expect(prompt.user.toLowerCase()).toContain('different');
    expect(prompt.user).toMatch(/angle|take/i);
  });

  it('describes the Instagram schema and includes the selected text', () => {
    const prompt = buildMetadataPrompt({
      platform: 'instagram',
      format: 'short',
      planTitle: 'My short',
      selectedText: 'short transcript body',
    });
    expect(prompt.user).toContain('instagram');
    expect(prompt.user).toContain('short transcript body');
    expect(prompt.user).toContain('2200');
    expect(prompt.user).toContain('hashtags');
    expect(prompt.user).toContain('caption');
  });
});

describe('content playbooks', () => {
  it('applies YouTube metadata and human-writing rules for youtube metadata', () => {
    const prompt = buildMetadataPrompt({
      platform: 'youtube',
      format: 'short',
      planTitle: 'Test',
      selectedText: 'Transcript text',
    });
    expect(prompt.system).toContain('Never use the Unicode em dash');
    expect(prompt.user).toContain('primary keyword in the first 40 characters');
    expect(prompt.user).toContain('4-6 words');
    expect(prompt.user).toContain('3-5 hashtags');
    expect(prompt.user).not.toContain('\u2014');
  });

  it('applies Instagram caption and hook rules', () => {
    const prompt = buildMetadataPrompt({
      platform: 'instagram',
      format: 'short',
      planTitle: 'Test',
      selectedText: 'Transcript text',
    });
    expect(prompt.user).toContain('up to 5 specific topic tags');
    expect(prompt.user).toContain('#fyp');
    expect(prompt.user).toContain('One ask only');
    expect(prompt.user).toContain('about 125 characters');
  });

  it('adds hook formulas and Reel structure to topic scripts', () => {
    const prompt = buildTopicScriptPrompt({
      topic: 'AI tools',
      subtopic: { title: 'Free tools', angle: 'a', hook: 'h', whyTrending: 'w', sourceUrls: [] },
      format: 'short',
      targetDurationSec: 60,
      language: 'en',
    });
    expect(prompt.user).toContain('Cost Confession');
    expect(prompt.user).toContain('at most 6 words');
    expect(prompt.user).toContain('YouTube rules');
    expect(prompt.user).toContain('Instagram Reel and caption rules');
  });

  it('suggests subtopics with hook formulas and human rules', () => {
    const prompt = buildSubtopicPrompt({
      topic: 'AI tools',
      format: 'short',
      targetDurationSec: 60,
      searchResults: [],
    });
    expect(prompt.user).toContain('Nobody Tells You');
    expect(prompt.system).toContain('Never use the Unicode em dash');
  });
});
