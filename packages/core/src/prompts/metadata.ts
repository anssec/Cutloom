import type { JobFormat } from '../domain/job';
import type { Prompt } from './plan';
import { HUMAN_WRITING_RULES, INSTAGRAM_PLAYBOOK, YOUTUBE_PLAYBOOK } from './playbooks';

export interface MetadataPromptContext {
  platform: 'youtube' | 'instagram';
  format: JobFormat;
  planTitle: string;
  selectedText: string;
  feedback?: string;
  previous?: unknown;
  regenerate?: boolean;
}

const JSON_ONLY_SYSTEM =
  'You are an expert social media copywriter. Return only valid JSON that matches the requested schema. Do not include markdown fences, comments or any text outside the JSON. ' +
  HUMAN_WRITING_RULES;

export function buildMetadataPrompt(ctx: MetadataPromptContext): Prompt {
  const platform = ctx.platform;
  const formatLabel = ctx.format === 'short' ? 'short vertical video (9:16)' : 'long-form video (16:9)';
  const parts = [
    `Platform: ${platform}.`,
    `Format: ${ctx.format} - ${formatLabel}.`,
    `Working title: ${ctx.planTitle}.`,
  ];
  if (platform === 'youtube') {
    parts.push(
      YOUTUBE_PLAYBOOK,
      'Write SEO-friendly YouTube metadata for this video. Return JSON with this exact shape: {"title":string,"description":string,"tags":string[]}.',
      'Constraints: title 1-100 characters; description 1-5000 characters; tags is an array of 10-15 short keyword strings in priority order, at most 30 tags and at most 500 characters in total. Put 3-5 hashtags at the bottom of the description, not in the title.',
    );
    if (ctx.format === 'short') {
      parts.push('This is a vertical Short. Use a 4-6 word title (about 20-40 characters), put the hook in the first 125 characters of the description, and include #Shorts naturally in the description.');
    }
  } else {
    parts.push(
      INSTAGRAM_PLAYBOOK,
      'Write an Instagram caption for this Reel. Return JSON with this exact shape: {"caption":string,"hashtags":string[]}.',
      'Constraints: caption 1-2200 characters, first line at most about 125 characters; hashtags is an array of at most 5 specific strings and each must start with # without spaces. Leave the hashtags array empty if none are genuinely useful.',
    );
  }
  parts.push('The video transcript follows:', ctx.selectedText);
  if (ctx.feedback && ctx.feedback.trim()) {
    parts.push(`Owner feedback to follow: ${ctx.feedback.trim()}`);
  }
  if (ctx.previous !== undefined && ctx.previous !== null) {
    parts.push(`Previous metadata (JSON): ${JSON.stringify(ctx.previous)}`);
  }
  if (ctx.regenerate) {
    parts.push('Make a meaningfully different take from the previous metadata: use a different hook, title/caption angle and angle.');
  }
  parts.push('Do not make false claims and do not keyword-stuff.');
  return { system: JSON_ONLY_SYSTEM, user: parts.join('\n') };
}
