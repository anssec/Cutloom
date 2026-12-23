import { describe, expect, it } from 'vitest';
import { containsDevanagari, toHinglish } from '../src/domain/hinglish';

describe('toHinglish', () => {
  it('transliterates Devanagari sentences into readable Hinglish', () => {
    expect(toHinglish('नमस्ते दोस्तों')).toBe('namaste doston');
    expect(toHinglish('यह वीडियो में है।')).toBe('yeh video mein hai.');
    expect(toHinglish('AI का use करो')).toBe('AI ka use karo');
    expect(toHinglish('मैं आपसे बात कर रहा हूँ')).toBe('main aapse baat kar raha hoon');
  });

  it('keeps English text unchanged', () => {
    expect(toHinglish('Hello world, this is a test.')).toBe('Hello world, this is a test.');
    expect(containsDevanagari('Hello world')).toBe(false);
    expect(containsDevanagari('नमस्ते')).toBe(true);
  });

  it('handles punctuation and numbers', () => {
    expect(toHinglish('क्या आप 10 मिनट में सीख सकते हैं?')).toBe('kya aap 10 minute mein seekh sakte hain?');
  });
});
