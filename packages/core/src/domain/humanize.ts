import { SLOP_RULES } from './humanizeData';

const INVISIBLE_CHARS =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0000}-\u{E007F}/gu;

export function removeInvisibleChars(text: string): string {
  return text.replace(INVISIBLE_CHARS, '');
}

function cleanupPunctuation(text: string): string {
  return text
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/([,;:])\s*\./g, '.')
    .replace(/\.\s*,/g, '.')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/^[,;:\s]+/, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Typography and invisible-character cleanup from the Instagram humanizer skill.
 * Em dashes become commas, en dashes become hyphens, curly quotes become straight.
 */
export function normalizeTypography(text: string): string {
  const cleaned = removeInvisibleChars(text)
    .replace(/\s*\u2014\s*/g, ', ')
    .replace(/\s*\u2013\s*/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u00A0/g, ' ');
  return cleanupPunctuation(cleaned);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceSlopSegment(segment: string): string {
  let text = segment;
  for (const rule of SLOP_RULES) {
    const pattern = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(rule.find)}(?![A-Za-z0-9])`, 'gi');
    text = text.replace(pattern, (match) => {
      if (!rule.replace) return '';
      if (match[0] === match[0].toUpperCase()) {
        return rule.replace[0].toUpperCase() + rule.replace.slice(1);
      }
      return rule.replace;
    });
  }
  return text;
}

/** Humanize generated copy: clean typography, then replace stock AI phrases outside URLs. */
function humanizeSegment(segment: string): string {
  const leading = /^\s/.test(segment) ? ' ' : '';
  const trailing = /\s$/.test(segment) ? ' ' : '';
  const core = normalizeTypography(replaceSlopSegment(segment));
  if (!core) return segment.trim() ? '' : segment;
  return `${leading}${core}${trailing}`;
}

export function humanizeText(text: string): string {
  let result = '';
  let lastIndex = 0;
  const urlRe = /https?:\/\/[^\s)\]}"']+/g;
  let match: RegExpExecArray | null;
  while ((match = urlRe.exec(text)) !== null) {
    result += humanizeSegment(text.slice(lastIndex, match.index));
    result += match[0];
    lastIndex = urlRe.lastIndex;
  }
  result += humanizeSegment(text.slice(lastIndex));
  return cleanupPunctuation(result);
}

export function humanizeDeep<T>(value: T): T {
  if (typeof value === 'string') return humanizeText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => humanizeDeep(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = humanizeDeep(item);
    }
    return out as T;
  }
  return value;
}

export function cleanDisplayText(text: string): string {
  return normalizeTypography(text);
}

export function cleanDisplayDeep<T>(value: T): T {
  if (typeof value === 'string') return normalizeTypography(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => cleanDisplayDeep(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = cleanDisplayDeep(item);
    }
    return out as T;
  }
  return value;
}
