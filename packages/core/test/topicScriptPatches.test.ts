import { describe, expect, it } from 'vitest';
import { applyScriptPatches, type TopicScript } from '../src/domain/topic';

const script: TopicScript = {
  title: 'AI tools',
  hook: 'You do not need a budget.',
  scenes: [
    {
      narration: 'Start with a free script tool today.',
      onScreenText: 'Script first',
      keyPoints: ['Free tool', 'Fast output'],
      stat: { value: '2x', label: 'faster' },
      stockQuery: 'laptop',
    },
  ],
  cta: 'Follow for more.',
  titleOptions: ['Option A', 'Option B'],
};

describe('applyScriptPatches', () => {
  it('applies spelling fixes to top-level, scene, key point, stat and title option fields', () => {
    const patched = applyScriptPatches(script, [
      { path: 'title', value: 'Free AI video tools' },
      { path: 'hook', value: 'You do not need a big budget.' },
      { path: 'cta', value: 'Follow for more ideas.' },
      { path: 'titleOptions.1', value: 'Option B fixed' },
      { path: 'scenes.0.narration', value: 'Start with a free script tool today.' },
      { path: 'scenes.0.onScreenText', value: 'Script first' },
      { path: 'scenes.0.keyPoints.0', value: 'Free script tool' },
      { path: 'scenes.0.stat.value', value: '3x' },
      { path: 'scenes.0.stat.label', value: 'faster writing' },
      { path: 'scenes.0.stockQuery', value: 'laptop desk' },
    ]);
    expect(patched).not.toBeNull();
    expect(patched!.title).toBe('Free AI video tools');
    expect(patched!.cta).toBe('Follow for more ideas.');
    expect(patched!.titleOptions[1]).toBe('Option B fixed');
    expect(patched!.scenes[0]!.keyPoints![0]).toBe('Free script tool');
    expect(patched!.scenes[0]!.stat).toEqual({ value: '3x', label: 'faster writing' });
    expect(patched!.scenes[0]!.stockQuery).toBe('laptop desk');
    // The original script is not mutated.
    expect(script.title).toBe('AI tools');
  });

  it('returns null for invalid paths, out-of-range indexes and invalid field values', () => {
    expect(applyScriptPatches(script, [{ path: 'scenes.9.narration', value: 'x' }])).toBeNull();
    expect(applyScriptPatches(script, [{ path: 'scenes.0.keyPoints.5', value: 'x' }])).toBeNull();
    expect(applyScriptPatches(script, [{ path: 'scenes.0.title', value: 'x' }])).toBeNull();
    expect(applyScriptPatches(script, [{ path: 'titleOptions.5', value: 'x' }])).toBeNull();
    expect(applyScriptPatches(script, [{ path: 'unknown', value: 'x' }])).toBeNull();
    expect(applyScriptPatches(script, [{ path: 'title', value: 'x'.repeat(200) }])).toBeNull();
  });

  it('does not allow adding or removing scenes or key points', () => {
    expect(applyScriptPatches(script, [{ path: 'scenes.1.narration', value: 'x' }])).toBeNull();
    expect(applyScriptPatches(script, [{ path: 'scenes.0.keyPoints', value: 'x' }])).toBeNull();
  });
});
