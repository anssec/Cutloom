import type { CaptionCue, TopicScript } from '@video-workflow/core/domain';
import { escapeAssText, formatAssTime } from '@video-workflow/core/domain';

export type TopicChapterKind = 'hook' | 'scene' | 'cta';

export type IconTheme =
  | 'shield'
  | 'money'
  | 'lock'
  | 'router'
  | 'phone'
  | 'mail'
  | 'warning'
  | 'key'
  | 'check'
  | 'news'
  | 'ai'
  | 'chat'
  | 'calendar'
  | 'bolt'
  | 'play'
  | 'star';

export interface TopicChapter {
  kind: TopicChapterKind;
  sceneIndex?: number;
  startSec: number;
  endSec: number;
  title: string;
  iconText: string;
  accent: string;
  icon: IconTheme;
  label: string;
}

export interface TopicMotionOptions {
  width: number;
  height: number;
  durationSec: number;
}

interface AssEvent {
  layer: number;
  startSec: number;
  endSec: number;
  style: string;
  text: string;
}

const THEME_ACCENT: Record<IconTheme, string> = {
  shield: '#22d3ee',
  money: '#34d399',
  lock: '#a78bfa',
  router: '#38bdf8',
  phone: '#60a5fa',
  mail: '#fb7185',
  warning: '#f97316',
  key: '#c084fc',
  check: '#4ade80',
  news: '#fbbf24',
  ai: '#e879f9',
  chat: '#fb923c',
  calendar: '#2dd4bf',
  bolt: '#facc15',
  play: '#f472b6',
  star: '#f59e0b',
};

const ICON_RULES: Array<{ icon: IconTheme; pattern: RegExp }> = [
  { icon: 'chat', pattern: /\b(comment|subscribe|follow|share|message|reply|cta|like)\b/i },
  { icon: 'shield', pattern: /\b(security|secure|veteran|veterans|protect|protection|privacy|safety)\b/i },
  { icon: 'router', pattern: /\b(router|wifi|wi-fi|network|internet|firmware|modem|admin|broadband)\b/i },
  { icon: 'key', pattern: /\b(password|passwords|passkey|login|otp|two.factor|2fa|authentication|fingerprint|key)\b/i },
  { icon: 'mail', pattern: /\b(phish|phishing|scam|fraud|fake|mail|email|inbox|link)\b/i },
  { icon: 'warning', pattern: /\b(hack|hacking|attack|attacks|malware|virus|danger|warning|risk|threat)\b/i },
  { icon: 'money', pattern: /\b(cash|money|rupee|wallet|bank|payment|upi|budget|cost|cheap|cheaper|save|saving|envelope|bill|notes)\b/i },
  { icon: 'lock', pattern: /\b(lock|locked|encrypt|encrypted|safe)\b/i },
  { icon: 'news', pattern: /\b(news|article|report|headline|bbc|study|research|reporter|press)\b/i },
  { icon: 'calendar', pattern: /\b(day|today|tonight|date|week|month|year|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov)\b/i },
  { icon: 'check', pattern: /\b(check|update|verify|done|step|tip|rule|prepare|ready|tonight)\b/i },
  { icon: 'phone', pattern: /\b(phone|call|mobile|sim|app)\b/i },
  { icon: 'ai', pattern: /\b(ai|artificial|chatgpt|bot|automation|future|tech)\b/i },
  { icon: 'bolt', pattern: /\b(fast|quick|instant|minute|minutes|second|seconds|speed)\b/i },
  { icon: 'play', pattern: /\b(watch|video|start|play)\b/i },
];

export function iconThemeFor(text: string): IconTheme {
  for (const rule of ICON_RULES) {
    if (rule.pattern.test(text)) return rule.icon;
  }
  return 'star';
}

function fallbackTitle(narration: string): string {
  const words = narration.trim().split(/\s+/).filter(Boolean).slice(0, 7);
  return words.join(' ');
}

interface ChapterPart {
  kind: TopicChapterKind;
  sceneIndex?: number;
  title: string;
  iconText: string;
  narration: string;
  label: string;
}

/**
 * Build animated chapters for the whole voiceover: the hook (using the video title),
 * one chapter per scene, then the CTA. Timing is proportional to the spoken text length
 * so the on-screen changes follow the narration, including the hook and CTA that the old
 * scene-only timing ignored.
 */
export function buildTopicChapters(script: TopicScript, durationSec: number): TopicChapter[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];

  const parts: ChapterPart[] = [];
  const hook = script.hook.trim();
  if (hook) {
    parts.push({
      kind: 'hook',
      title: script.title.trim() || hook,
      iconText: `${script.title} ${hook}`,
      narration: hook,
      label: 'INTRO',
    });
  }
  const sceneCount = script.scenes.length;
  script.scenes.forEach((scene, index) => {
    const narration = scene.narration.trim();
    const title = scene.onScreenText.trim() || fallbackTitle(narration) || script.title;
    parts.push({
      kind: 'scene',
      sceneIndex: index,
      title,
      iconText: [
        scene.onScreenText,
        scene.narration,
        scene.visualPrompt ?? '',
        scene.stockQuery ?? '',
      ].join(' '),
      narration,
      label: `SCENE ${index + 1} / ${sceneCount}`,
    });
  });
  const cta = script.cta.trim();
  if (cta) {
    parts.push({
      kind: 'cta',
      title: cta,
      iconText: cta,
      narration: cta,
      label: 'NEXT STEP',
    });
  }
  if (parts.length === 0) return [];

  const weights = parts.map((part) => Math.max(1, part.narration.length));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const chapters: TopicChapter[] = [];
  let cursor = 0;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    const isLast = index === parts.length - 1;
    const share = weights[index] / totalWeight;
    const end = isLast ? durationSec : Math.min(durationSec, cursor + share * durationSec);
    if (end - cursor >= 0.25) {
      // The on-screen title is the strongest signal for a scene's visual theme.
      // Fall back to the combined title/narration/prompt text only when the title
      // itself has no recognizable theme (e.g. "BBC Future, 9 Dec" vs a cash scene
      // whose narration happens to mention a network failure).
      const titleIcon = part.kind === 'scene' ? iconThemeFor(part.title) : 'star';
      const icon = titleIcon !== 'star' ? titleIcon : iconThemeFor(part.iconText);
      chapters.push({
        kind: part.kind,
        ...(part.sceneIndex !== undefined ? { sceneIndex: part.sceneIndex } : {}),
        startSec: cursor,
        endSec: end,
        title: part.title,
        iconText: part.iconText,
        accent: THEME_ACCENT[icon],
        icon,
        label: part.label,
      });
    }
    cursor = end;
  }
  if (chapters.length > 0) {
    chapters[0].startSec = 0;
    chapters[chapters.length - 1].endSec = durationSec;
  }
  return chapters;
}

type Point = [number, number];
type Transform = (x: number, y: number) => Point;

type Prim =
  | { type: 'rect'; x: number; y: number; w: number; h: number; r?: number }
  | { type: 'circle'; cx: number; cy: number; r: number }
  | { type: 'poly'; points: Point[] }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number; w: number };

const IDENTITY: Transform = (x, y) => [x, y];

function fmt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
}

function inlineColor(hex: string, alpha = 0): string {
  const clean = hex.replace(/^#/, '').toUpperCase();
  const safe = /^[0-9A-F]{6}$/.test(clean) ? clean : 'FFFFFF';
  const r = safe.slice(0, 2);
  const g = safe.slice(2, 4);
  const b = safe.slice(4, 6);
  const tag = `&H${b}${g}${r}&`;
  if (alpha === 0) return tag;
  const a = Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0').toUpperCase();
  return `${tag}\\1a&H${a}&`;
}

function polygonPath(tx: Transform, points: Point[]): string {
  if (points.length === 0) return '';
  const transformed = points.map(([x, y]) => tx(x, y));
  const first = transformed[0];
  const rest = transformed.slice(1);
  return `m ${fmt(first[0])} ${fmt(first[1])} l ${rest
    .map(([x, y]) => `${fmt(x)} ${fmt(y)}`)
    .join(' ')}`;
}

function circlePath(tx: Transform, cx: number, cy: number, radius: number, segments = 28): string {
  const points: Point[] = [];
  for (let index = 0; index < segments; index++) {
    const angle = (index / segments) * Math.PI * 2;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  points.push(points[0]);
  return polygonPath(tx, points);
}

function roundedRectPath(
  tx: Transform,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r === 0) {
    return polygonPath(tx, [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
      [x, y],
    ]);
  }
  const c = r * 0.447715;
  const P = (px: number, py: number) => {
    const [txp, typ] = tx(px, py);
    return `${fmt(txp)} ${fmt(typ)}`;
  };
  return [
    `m ${P(x + r, y)}`,
    `l ${P(x + width - r, y)}`,
    `b ${P(x + width - r + c, y)} ${P(x + width, y + r - c)} ${P(x + width, y + r)}`,
    `l ${P(x + width, y + height - r)}`,
    `b ${P(x + width, y + height - r + c)} ${P(x + width - r + c, y + height)} ${P(x + width - r, y + height)}`,
    `l ${P(x + r, y + height)}`,
    `b ${P(x + r - c, y + height)} ${P(x, y + height - r + c)} ${P(x, y + height - r)}`,
    `l ${P(x, y + r)}`,
    `b ${P(x, y + r - c)} ${P(x + r - c, y)} ${P(x + r, y)}`,
  ].join(' ');
}

function lineQuad(x1: number, y1: number, x2: number, y2: number, width: number): Point[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const nx = (-dy / length) * (width / 2);
  const ny = (dx / length) * (width / 2);
  return [
    [x1 + nx, y1 + ny],
    [x2 + nx, y2 + ny],
    [x2 - nx, y2 - ny],
    [x1 - nx, y1 - ny],
    [x1 + nx, y1 + ny],
  ];
}

function renderPrims(tx: Transform, prims: Prim[]): string {
  return prims
    .map((prim) => {
      switch (prim.type) {
        case 'rect':
          return roundedRectPath(tx, prim.x, prim.y, prim.w, prim.h, prim.r ?? 0);
        case 'circle':
          return circlePath(tx, prim.cx, prim.cy, prim.r);
        case 'poly':
          return polygonPath(tx, prim.points);
        case 'line':
          return polygonPath(tx, lineQuad(prim.x1, prim.y1, prim.x2, prim.y2, prim.w));
      }
    })
    .filter(Boolean)
    .join(' ');
}

function starPoints(cx: number, cy: number, outer: number, inner: number): Point[] {
  const points: Point[] = [];
  for (let index = 0; index < 10; index++) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  points.push(points[0]);
  return points;
}

interface IconShape {
  base: Prim[];
  cut?: Prim[];
}

const ICONS: Record<IconTheme, IconShape> = {
  shield: {
    base: [
      { type: 'poly', points: [[50, 8], [84, 22], [84, 50], [50, 92], [16, 50], [16, 22]] },
    ],
    cut: [
      { type: 'poly', points: [[29, 50], [36, 43], [46, 54], [64, 31], [71, 37], [46, 67]] },
    ],
  },
  money: {
    base: [
      { type: 'rect', x: 12, y: 31, w: 76, h: 40, r: 7 },
    ],
    cut: [
      { type: 'circle', cx: 50, cy: 51, r: 11 },
      { type: 'circle', cx: 25, cy: 51, r: 3 },
      { type: 'circle', cx: 75, cy: 51, r: 3 },
    ],
  },
  lock: {
    base: [
      { type: 'rect', x: 27, y: 44, w: 46, h: 38, r: 8 },
      { type: 'line', x1: 36, y1: 48, x2: 36, y2: 30, w: 8 },
      { type: 'line', x1: 36, y1: 30, x2: 64, y2: 30, w: 8 },
      { type: 'line', x1: 64, y1: 30, x2: 64, y2: 48, w: 8 },
    ],
    cut: [
      { type: 'circle', cx: 50, cy: 58, r: 5 },
      { type: 'rect', x: 47, y: 58, w: 6, h: 13, r: 3 },
    ],
  },
  router: {
    base: [
      { type: 'rect', x: 13, y: 56, w: 74, h: 23, r: 7 },
      { type: 'line', x1: 30, y1: 58, x2: 18, y2: 26, w: 6 },
      { type: 'line', x1: 70, y1: 58, x2: 82, y2: 26, w: 6 },
    ],
    cut: [
      { type: 'circle', cx: 28, cy: 68, r: 3.5 },
      { type: 'circle', cx: 41, cy: 68, r: 3.5 },
    ],
  },
  phone: {
    base: [
      { type: 'rect', x: 34, y: 11, w: 32, h: 78, r: 9 },
    ],
    cut: [
      { type: 'rect', x: 39, y: 21, w: 22, h: 52, r: 3 },
      { type: 'circle', cx: 50, cy: 80, r: 3 },
    ],
  },
  mail: {
    base: [
      { type: 'rect', x: 15, y: 31, w: 70, h: 42, r: 7 },
    ],
    cut: [
      { type: 'poly', points: [[18, 34], [82, 34], [50, 56]] },
    ],
  },
  warning: {
    base: [
      { type: 'poly', points: [[50, 10], [91, 85], [9, 85]] },
    ],
    cut: [
      { type: 'rect', x: 46, y: 35, w: 8, h: 25, r: 4 },
      { type: 'circle', cx: 50, cy: 73, r: 4.5 },
    ],
  },
  key: {
    base: [
      { type: 'circle', cx: 30, cy: 50, r: 17 },
      { type: 'rect', x: 44, y: 44, w: 44, h: 12, r: 4 },
      { type: 'rect', x: 72, y: 50, w: 8, h: 17, r: 2 },
      { type: 'rect', x: 59, y: 50, w: 6, h: 12, r: 2 },
    ],
    cut: [{ type: 'circle', cx: 30, cy: 50, r: 6 }],
  },
  check: {
    base: [
      { type: 'line', x1: 24, y1: 50, x2: 43, y2: 70, w: 12 },
      { type: 'line', x1: 43, y1: 70, x2: 79, y2: 29, w: 12 },
    ],
  },
  news: {
    base: [{ type: 'rect', x: 15, y: 19, w: 70, h: 64, r: 7 }],
    cut: [
      { type: 'rect', x: 26, y: 31, w: 48, h: 7, r: 2 },
      { type: 'rect', x: 26, y: 44, w: 48, h: 4, r: 2 },
      { type: 'rect', x: 26, y: 54, w: 31, h: 4, r: 2 },
      { type: 'rect', x: 26, y: 64, w: 44, h: 4, r: 2 },
    ],
  },
  ai: {
    base: [
      { type: 'poly', points: [[50, 7], [61, 38], [92, 50], [61, 62], [50, 93], [39, 62], [8, 50], [39, 38]] },
    ],
    cut: [
      { type: 'circle', cx: 73, cy: 26, r: 5 },
      { type: 'circle', cx: 82, cy: 35, r: 3 },
    ],
  },
  chat: {
    base: [
      { type: 'rect', x: 11, y: 18, w: 78, h: 48, r: 11 },
      { type: 'poly', points: [[30, 63], [26, 89], [50, 66]] },
    ],
    cut: [
      { type: 'circle', cx: 33, cy: 42, r: 4.5 },
      { type: 'circle', cx: 50, cy: 42, r: 4.5 },
      { type: 'circle', cx: 67, cy: 42, r: 4.5 },
    ],
  },
  calendar: {
    base: [{ type: 'rect', x: 15, y: 19, w: 70, h: 66, r: 7 }],
    cut: [
      { type: 'rect', x: 21, y: 35, w: 58, h: 4, r: 2 },
      { type: 'circle', cx: 32, cy: 52, r: 3.5 },
      { type: 'circle', cx: 50, cy: 52, r: 3.5 },
      { type: 'circle', cx: 68, cy: 52, r: 3.5 },
      { type: 'circle', cx: 32, cy: 67, r: 3.5 },
      { type: 'circle', cx: 50, cy: 67, r: 3.5 },
      { type: 'circle', cx: 68, cy: 67, r: 3.5 },
    ],
  },
  bolt: {
    base: [
      { type: 'poly', points: [[57, 7], [25, 53], [46, 53], [39, 93], [75, 43], [54, 43]] },
    ],
  },
  play: {
    base: [{ type: 'circle', cx: 50, cy: 50, r: 39 }],
    cut: [{ type: 'poly', points: [[42, 29], [75, 50], [42, 71]] }],
  },
  star: {
    base: [{ type: 'poly', points: starPoints(50, 50, 40, 17) }],
  },
};

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrapTitle(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = kept[kept.length - 1];
  kept[kept.length - 1] = last.length > maxChars - 1 ? `${last.slice(0, Math.max(1, maxChars - 1))}...` : `${last}...`;
  return kept;
}

interface Layout {
  short: boolean;
  captionSize: number;
  captionMarginV: number;
  bandHeight: number;
  card: { x: number; y: number; w: number; h: number; r: number };
  icon: { x: number; y: number; r: number; size: number };
  title: { x: number; y: number; baseSize: number; maxChars: number; maxLines: number };
  kicker: { x: number; y: number; size: number; height: number; padding: number };
  underline: { width: number; height: number };
  progress: { x: number; y: number; height: number };
}

function layoutFor(width: number, height: number): Layout {
  const short = height > width;
  if (short) {
    return {
      short,
      captionSize: 64,
      captionMarginV: 250,
      bandHeight: 540,
      card: { x: 70, y: 110, w: 940, h: 1210, r: 56 },
      icon: { x: 540, y: 510, r: 168, size: 236 },
      title: { x: 540, y: 1000, baseSize: 86, maxChars: 15, maxLines: 4 },
      kicker: { x: 120, y: 158, size: 31, height: 58, padding: 26 },
      underline: { width: 280, height: 12 },
      progress: { x: 60, y: 28, height: 10 },
    };
  }
  return {
    short,
    captionSize: 50,
    captionMarginV: 85,
    bandHeight: 230,
    card: { x: 160, y: 60, w: 1600, h: 650, r: 48 },
    icon: { x: 960, y: 220, r: 96, size: 138 },
    title: { x: 960, y: 480, baseSize: 66, maxChars: 32, maxLines: 4 },
    kicker: { x: 205, y: 90, size: 27, height: 52, padding: 22 },
    underline: { width: 240, height: 10 },
    progress: { x: 80, y: 22, height: 10 },
  };
}

function buildFloatingEvents(chapters: TopicChapter[], opts: TopicMotionOptions, layout: Layout): AssEvent[] {
  const events: AssEvent[] = [];
  const { width, height } = opts;
  const base = Math.min(width, height);
  const count = layout.short ? 4 : 5;

  chapters.forEach((chapter, chapterIndex) => {
    const duration = chapter.endSec - chapter.startSec;
    if (duration <= 0.4) return;
    const rng = mulberry32(0x9e3779b9 ^ ((chapterIndex + 1) * 0x45d9f3b));
    const durationMs = Math.round(duration * 1000);
    const fade = Math.min(500, Math.round(durationMs / 4));

    for (let shapeIndex = 0; shapeIndex < count; shapeIndex++) {
      const kind = Math.floor(rng() * 4);
      const startX = rng() * width;
      const startY = height * (0.06 + rng() * 0.86);
      const endX = clamp(startX + (rng() - 0.5) * width * 0.32, -base * 0.25, width + base * 0.25);
      const endY = clamp(startY + (rng() - 0.5) * height * 0.16, -base * 0.25, height + base * 0.25);
      const alpha = kind === 0 ? 0x98 : kind === 1 ? 0x58 : 0x78;
      const color = inlineColor(chapter.accent, alpha);

      if (kind === 0) {
        const radius = base * (0.11 + rng() * 0.1);
        const path = circlePath(IDENTITY, 0, 0, radius);
        events.push({
          layer: 0,
          startSec: chapter.startSec,
          endSec: chapter.endSec,
          style: 'Graphics',
          text: `{\\an5\\move(${fmt(startX)},${fmt(startY)},${fmt(endX)},${fmt(endY)},0,${durationMs})\\fad(${fade},${fade})\\p1\\c${color}}${path}`,
        });
      } else if (kind === 1) {
        const radius = base * (0.022 + rng() * 0.032);
        const path = circlePath(IDENTITY, 0, 0, radius);
        events.push({
          layer: 0,
          startSec: chapter.startSec,
          endSec: chapter.endSec,
          style: 'Graphics',
          text: `{\\an5\\move(${fmt(startX)},${fmt(startY)},${fmt(endX)},${fmt(endY)},0,${durationMs})\\fad(${fade},${fade})\\p1\\c${color}}${path}`,
        });
      } else if (kind === 2) {
        const size = base * (0.07 + rng() * 0.06);
        const thickness = size * 0.28;
        const path = `${roundedRectPath(IDENTITY, -size / 2, -thickness / 2, size, thickness, thickness / 2)} ${roundedRectPath(
          IDENTITY,
          -thickness / 2,
          -size / 2,
          thickness,
          size,
          thickness / 2,
        )}`;
        events.push({
          layer: 0,
          startSec: chapter.startSec,
          endSec: chapter.endSec,
          style: 'Graphics',
          text: `{\\an5\\move(${fmt(startX)},${fmt(startY)},${fmt(endX)},${fmt(endY)},0,${durationMs})\\fad(${fade},${fade})\\p1\\c${color}\\frz0\\t(0,${durationMs},\\frz90)}${path}`,
        });
      } else {
        const radius = base * (0.045 + rng() * 0.045);
        const path = polygonPath(IDENTITY, [
          [0, -radius],
          [radius * 0.9, radius * 0.65],
          [-radius * 0.9, radius * 0.65],
          [0, -radius],
        ]);
        events.push({
          layer: 0,
          startSec: chapter.startSec,
          endSec: chapter.endSec,
          style: 'Graphics',
          text: `{\\an5\\move(${fmt(startX)},${fmt(startY)},${fmt(endX)},${fmt(endY)},0,${durationMs})\\fad(${fade},${fade})\\p1\\c${color}\\frz0\\t(0,${durationMs},\\frz-120)}${path}`,
        });
      }
    }
  });

  return events;
}

function buildCaptionEvents(
  captions: CaptionCue[],
  chapters: TopicChapter[],
  opts: TopicMotionOptions,
): AssEvent[] {
  const events: AssEvent[] = [];
  const fallbackAccent = '#fbbf24';
  for (const cue of captions) {
    const start = Math.max(0, cue.startSec);
    const end = Math.min(opts.durationSec, cue.endSec);
    if (!(end - start >= 0.05)) continue;
    const words = cue.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const chapter = chapters.find((item) => start >= item.startSec && start < item.endSec);
    const accent = chapter?.accent ?? fallbackAccent;
    const weights = words.map((word) => Math.max(1, word.length + 1));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const duration = end - start;
    let cursor = start;

    words.forEach((word, index) => {
      const wordStart = cursor;
      const wordEnd = index === words.length - 1 ? end : cursor + (weights[index] / totalWeight) * duration;
      cursor = wordEnd;
      if (wordEnd - wordStart < 0.015) return;
      const highlighted = words
        .map((candidate, candidateIndex) => {
          const escaped = escapeAssText(candidate);
          if (candidateIndex !== index) return escaped;
          return `{\\c${inlineColor(accent)}}${escaped}{\\c${inlineColor('#ffffff')}}`;
        })
        .join(' ');
      const fadeIn = index === 0 ? 60 : 0;
      const fadeOut = index === words.length - 1 ? 60 : 0;
      const fade = fadeIn || fadeOut ? `{\\fad(${fadeIn},${fadeOut})}` : '';
      events.push({
        layer: 9,
        startSec: wordStart,
        endSec: wordEnd,
        style: 'Caption',
        text: `${fade}${highlighted}`,
      });
    });
  }
  return events;
}

/**
 * Build the full animated ASS graphics layer for a topic video: animated cards,
 * scene icons, kinetic titles, floating shapes, progress bar and word-highlighted captions.
 */
export function buildTopicMotionAss(
  chapters: TopicChapter[],
  captions: CaptionCue[],
  opts: TopicMotionOptions,
): string {
  const { width, height, durationSec } = opts;
  const layout = layoutFor(width, height);
  const events: AssEvent[] = [];

  // Soft bottom band keeps captions readable over the animated background.
  const bandY = height - layout.bandHeight;
  events.push({
    layer: 1,
    startSec: 0,
    endSec: durationSec,
    style: 'Graphics',
    text: `{\\an7\\pos(0,${fmt(bandY)})\\p1\\c${inlineColor('#000000', 0xb4)}}${roundedRectPath(
      IDENTITY,
      0,
      0,
      width,
      layout.bandHeight,
      0,
    )}`,
  });

  // Progress track and per-chapter filling segments.
  const progressWidth = width - layout.progress.x * 2;
  events.push({
    layer: 7,
    startSec: 0,
    endSec: durationSec,
    style: 'Graphics',
    text: `{\\an7\\pos(${layout.progress.x},${layout.progress.y})\\p1\\c${inlineColor(
      '#ffffff',
      0xa0,
    )}}${roundedRectPath(
      IDENTITY,
      0,
      0,
      progressWidth,
      layout.progress.height,
      layout.progress.height / 2,
    )}`,
  });
  for (const chapter of chapters) {
    const chapterDuration = chapter.endSec - chapter.startSec;
    if (chapterDuration <= 0) continue;
    const x = layout.progress.x + (chapter.startSec / durationSec) * progressWidth;
    const segmentWidth = Math.max(1, (chapterDuration / durationSec) * progressWidth);
    const ms = Math.max(100, Math.round(chapterDuration * 1000));
    events.push({
      layer: 8,
      startSec: chapter.startSec,
      endSec: durationSec,
      style: 'Graphics',
      text: `{\\an7\\pos(${fmt(x)},${layout.progress.y})\\p1\\c${inlineColor(
        chapter.accent,
      )}\\fscx0\\fscy100\\t(0,${ms},\\fscx100)}${roundedRectPath(
        IDENTITY,
        0,
        0,
        segmentWidth,
        layout.progress.height,
        layout.progress.height / 2,
      )}`,
    });
  }

  events.push(...buildFloatingEvents(chapters, opts, layout));

  // Chapter cards, icons, kickers and animated titles.
  for (const chapter of chapters) {
    const duration = chapter.endSec - chapter.startSec;
    if (duration <= 0.05) continue;
    const accent = chapter.accent;
    const card = layout.card;
    const cardCx = card.x + card.w / 2;
    const cardCy = card.y + card.h / 2;
    const accentColor = inlineColor(accent);
    const borderColor = inlineColor(accent, 0xb8);
    const cardColor = inlineColor('#0b1020', 0x55);

    events.push({
      layer: 2,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Graphics',
      text: `{\\an5\\pos(${cardCx},${cardCy})\\p1\\fad(220,280)\\fscx97\\fscy97\\t(0,420,\\fscx100\\fscy100)\\c${borderColor}}${roundedRectPath(
        IDENTITY,
        -card.w / 2 - 4,
        -card.h / 2 - 4,
        card.w + 8,
        card.h + 8,
        card.r + 4,
      )}`,
    });
    events.push({
      layer: 3,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Graphics',
      text: `{\\an5\\pos(${cardCx},${cardCy})\\p1\\fad(220,280)\\fscx97\\fscy97\\t(0,420,\\fscx100\\fscy100)\\c${cardColor}}${roundedRectPath(
        IDENTITY,
        -card.w / 2,
        -card.h / 2,
        card.w,
        card.h,
        card.r,
      )}`,
    });

    // Kicker pill (INTRO / SCENE n / NEXT STEP).
    const kicker = layout.kicker;
    const kickerWidth = Math.max(120, Math.round(chapter.label.length * kicker.size * 0.72 + kicker.padding * 2));
    const kickerX = kicker.x;
    const kickerY = kicker.y;
    events.push({
      layer: 5,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Graphics',
      text: `{\\an7\\move(${kickerX - 55},${kickerY},${kickerX},${kickerY},0,340)\\p1\\fad(160,220)\\c${accentColor}}${roundedRectPath(
        IDENTITY,
        0,
        0,
        kickerWidth,
        kicker.height,
        kicker.height / 2,
      )}`,
    });
    events.push({
      layer: 6,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Kicker',
      text: `{\\an4\\move(${kickerX + kicker.padding - 55},${kickerY + kicker.height / 2},${
        kickerX + kicker.padding
      },${kickerY + kicker.height / 2},0,340)\\fad(160,220)\\fs${kicker.size}\\c${inlineColor(
        '#0b1020',
      )}}${escapeAssText(chapter.label)}`,
    });

    // Icon glow, badge and vector icon.
    const icon = layout.icon;
    events.push({
      layer: 4,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Graphics',
      text: `{\\an5\\pos(${icon.x},${icon.y})\\p1\\fad(180,260)\\fscx0\\fscy0\\t(0,420,\\fscx112\\fscy112)\\t(420,620,\\fscx100\\fscy100)\\c${inlineColor(
        accent,
        0xb0,
      )}}${circlePath(IDENTITY, 0, 0, icon.r + 34)}`,
    });
    events.push({
      layer: 5,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Graphics',
      text: `{\\an5\\pos(${icon.x},${icon.y})\\p1\\fad(180,260)\\fscx0\\fscy0\\t(100,460,\\fscx112\\fscy112)\\t(460,630,\\fscx100\\fscy100)\\c${accentColor}}${circlePath(
        IDENTITY,
        0,
        0,
        icon.r,
      )}`,
    });
    const shape = ICONS[chapter.icon];
    const iconScale = icon.size / 100;
    const iconTransform: Transform = (x, y) => [(x - 50) * iconScale, (y - 50) * iconScale];
    const basePath = renderPrims(iconTransform, shape.base);
    if (basePath) {
      events.push({
        layer: 6,
        startSec: chapter.startSec,
        endSec: chapter.endSec,
        style: 'Graphics',
        text: `{\\an5\\pos(${icon.x},${icon.y})\\p1\\fad(180,260)\\fscx0\\fscy0\\t(140,500,\\fscx112\\fscy112)\\t(500,670,\\fscx100\\fscy100)\\c${inlineColor(
          '#ffffff',
        )}}${basePath}`,
      });
    }
    if (shape.cut && shape.cut.length > 0) {
      const cutPath = renderPrims(iconTransform, shape.cut);
      events.push({
        layer: 7,
        startSec: chapter.startSec,
        endSec: chapter.endSec,
        style: 'Graphics',
        text: `{\\an5\\pos(${icon.x},${icon.y})\\p1\\fad(180,260)\\fscx0\\fscy0\\t(140,500,\\fscx112\\fscy112)\\t(500,670,\\fscx100\\fscy100)\\c${accentColor}}${cutPath}`,
      });
    }

    // Wrapped, animated scene title.
    const titleLines = wrapTitle(chapter.title, layout.title.maxChars, layout.title.maxLines);
    const titleSize =
      titleLines.length <= 2
        ? layout.title.baseSize
        : titleLines.length === 3
          ? Math.round(layout.title.baseSize * 0.88)
          : Math.round(layout.title.baseSize * 0.76);
    const blockHeight = titleLines.length * titleSize * 1.14;
    const underlineY = layout.title.y + blockHeight / 2 + 34;
    const titleText = titleLines.map((line) => escapeAssText(line)).join('\\N');
    events.push({
      layer: 6,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Title',
      text: `{\\an5\\move(${layout.title.x},${layout.title.y + 34},${layout.title.x},${
        layout.title.y
      },0,400)\\fad(220,260)\\fs${titleSize}\\fscx94\\fscy94\\t(0,420,\\fscx100\\fscy100)}${titleText}`,
    });
    events.push({
      layer: 5,
      startSec: chapter.startSec,
      endSec: chapter.endSec,
      style: 'Graphics',
      text: `{\\an5\\pos(${layout.title.x},${fmt(underlineY)})\\p1\\fad(180,220)\\fscx0\\fscy100\\t(150,650,\\fscx100)\\c${accentColor}}${roundedRectPath(
        IDENTITY,
        -layout.underline.width / 2,
        -layout.underline.height / 2,
        layout.underline.width,
        layout.underline.height,
        layout.underline.height / 2,
      )}`,
    });
  }

  events.push(...buildCaptionEvents(captions, chapters, opts));

  events.sort((a, b) => a.startSec - b.startSec);

  const captionStyle = `Style: Caption,Noto Sans,${layout.captionSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,2,60,60,${layout.captionMarginV},1`;
  const titleStyle = `Style: Title,Noto Sans,${layout.title.baseSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,5,80,80,0,1`;
  const kickerStyle = `Style: Kicker,Noto Sans,${layout.kicker.size},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,60,60,0,1`;
  const graphicsStyle =
    'Style: Graphics,Noto Sans,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1';

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    captionStyle,
    titleStyle,
    kickerStyle,
    graphicsStyle,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events.map(
      (event) =>
        `Dialogue: ${event.layer},${formatAssTime(event.startSec)},${formatAssTime(
          event.endSec,
        )},${event.style},,0,0,0,,${event.text}`,
    ),
  ];
  return `${lines.join('\n')}\n`;
}
