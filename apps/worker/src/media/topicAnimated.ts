import type { CaptionCue, JobFormat, TopicScript } from '@video-workflow/core/domain';
import { normalizeCaptionCues } from '@video-workflow/core/domain';
import type { IconTheme, TopicChapter } from './topicGraphics';

export type AnimatedStyleId =
  | 'auto'
  | 'data-poster'
  | 'tech-blueprint'
  | 'clean-vector'
  | 'editorial-news'
  | 'kinetic-shorts';

export type ResolvedAnimatedStyle = Exclude<AnimatedStyleId, 'auto'>;

export interface TopicAnimatedOptions {
  script: TopicScript;
  captions: CaptionCue[];
  chapters: TopicChapter[];
  format: JobFormat;
  width: number;
  height: number;
  durationSec: number;
  topic?: string;
  /** Animated style id or auto (picks from the topic's content type). */
  style?: AnimatedStyleId;
}

const FONT_DISPLAY = "'Poppins', 'Noto Sans Devanagari', sans-serif";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, Math.max(1, maxChars - 1));
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > maxChars * 0.55 ? cut.slice(0, atWord) : cut).trim()}…`;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'are', 'was', 'were',
  'will', 'have', 'has', 'had', 'not', 'but', 'its', 'their', 'our', 'out', 'into', 'than',
  'then', 'when', 'what', 'why', 'how', 'can', 'could', 'should', 'would', 'about', 'after',
  'before', 'over', 'under', 'more', 'most', 'new', 'old', 'one', 'two', 'three', 'safe',
]);

function highlightIndex(words: string[]): number {
  let best = -1;
  let score = 0;
  words.forEach((word, index) => {
    if (/[0-9]/.test(word)) {
      best = index;
      score = 9999;
      return;
    }
    const clean = word.replace(/[^\p{L}]/gu, '');
    if (clean.length >= 5 && !STOP_WORDS.has(clean.toLowerCase()) && clean.length > score) {
      best = index;
      score = clean.length;
    }
  });
  return best;
}

function headlineHtml(title: string): string {
  const words = title.split(/\s+/).filter(Boolean);
  const highlight = highlightIndex(words);
  return words
    .map((word, index) => `<span class="hl${index === highlight ? ' accent' : ''}">${escapeHtml(word)}</span>`)
    .join(' ');
}

function titleForChapter(chapter: TopicChapter): string {
  const limit = chapter.kind === 'hook' ? 96 : chapter.kind === 'cta' ? 122 : 86;
  return truncate(chapter.title, limit);
}

function titleSizeFor(title: string, short: boolean): number {
  if (short) {
    if (title.length > 84) return 54;
    if (title.length > 60) return 62;
    if (title.length > 40) return 70;
    return 80;
  }
  if (title.length > 112) return 52;
  if (title.length > 84) return 60;
  if (title.length > 55) return 70;
  return 82;
}

interface StyleConfig {
  id: ResolvedAnimatedStyle;
  vars: Record<string, string>;
  accent: (theme: IconTheme, fallback: string) => string;
  backgroundHtml: string;
  backgroundTweens: (durationSec: number, short: boolean, height: number) => string[];
  extraCss: string;
}

const DATA_POSTER_ACCENTS: Partial<Record<IconTheme, string>> = {
  money: '#FFCF49',
  news: '#FFCF49',
  check: '#FFCF49',
  calendar: '#FFCF49',
  star: '#FFCF49',
  warning: '#FF5A6E',
  mail: '#FF5A6E',
  router: '#38BDF8',
  phone: '#38BDF8',
  shield: '#38BDF8',
  ai: '#38BDF8',
  bolt: '#38BDF8',
  chat: '#38BDF8',
  play: '#38BDF8',
  lock: '#A78BFA',
  key: '#A78BFA',
};

const TECH_ACCENTS: Partial<Record<IconTheme, string>> = {
  warning: '#FBBF24',
  money: '#34D399',
  news: '#7DD3FC',
  check: '#34D399',
  calendar: '#34D399',
  star: '#38BDF8',
  lock: '#A78BFA',
  key: '#A78BFA',
  mail: '#F472B6',
};

const CLEAN_ACCENTS: Partial<Record<IconTheme, string>> = {
  money: '#19A974',
  news: '#FF7A1A',
  check: '#19A974',
  calendar: '#FF7A1A',
  star: '#7C5CFF',
  warning: '#E5484D',
  mail: '#E5484D',
  router: '#2F6BFF',
  phone: '#2F6BFF',
  shield: '#2F6BFF',
  ai: '#2F6BFF',
  bolt: '#2F6BFF',
  chat: '#2F6BFF',
  play: '#2F6BFF',
  lock: '#7C5CFF',
  key: '#7C5CFF',
};

const NEWS_ACCENTS: Partial<Record<IconTheme, string>> = {
  warning: '#D7263D',
  mail: '#D7263D',
  money: '#D7263D',
  news: '#D7263D',
  router: '#1D4ED8',
  phone: '#1D4ED8',
  shield: '#1D4ED8',
  ai: '#1D4ED8',
  bolt: '#1D4ED8',
  chat: '#1D4ED8',
  play: '#1D4ED8',
  lock: '#6D28D9',
  key: '#6D28D9',
  check: '#D7263D',
  calendar: '#D7263D',
  star: '#D7263D',
};

const SHORTS_ACCENTS: Partial<Record<IconTheme, string>> = {
  money: '#F5FF3B',
  news: '#F5FF3B',
  check: '#F5FF3B',
  calendar: '#F5FF3B',
  star: '#F5FF3B',
  warning: '#FF3D81',
  mail: '#FF3D81',
  router: '#3BF5FF',
  phone: '#3BF5FF',
  shield: '#3BF5FF',
  ai: '#3BF5FF',
  bolt: '#3BF5FF',
  chat: '#3BF5FF',
  play: '#3BF5FF',
  lock: '#C084FC',
  key: '#C084FC',
};

function pickAccent(map: Partial<Record<IconTheme, string>>, fallback: string, theme: IconTheme): string {
  return map[theme] ?? fallback;
}

const STYLE_CONFIGS: Record<ResolvedAnimatedStyle, StyleConfig> = {
  'data-poster': {
    id: 'data-poster',
    vars: {
      '--bg':
        'radial-gradient(90% 70% at 78% 8%, #2A2440 0%, transparent 55%), radial-gradient(80% 70% at 8% 92%, #1B2A33 0%, transparent 60%), linear-gradient(160deg, #0E0D17 0%, #12101F 48%, #0B0A12 100%)',
      '--paper': '#F7F3E8',
      '--muted': 'rgba(226, 232, 240, 0.78)',
      '--card-bg': 'rgba(10, 9, 18, 0.72)',
      '--card-border': 'rgba(255, 255, 255, 0.14)',
      '--card-radius': '18px',
      '--pill-bg': 'rgba(10, 9, 18, 0.78)',
      '--pill-border': 'rgba(255, 255, 255, 0.12)',
      '--pill-text': '#F7F3E8',
      '--grid-color': 'rgba(255, 207, 73, 0.1)',
      '--grid-size': '120px',
      '--bar-to': '#FFFFFF',
    },
    accent: (theme, fallback) => pickAccent(DATA_POSTER_ACCENTS, fallback, theme),
    backgroundHtml: `<div class="grid" data-layout-ignore></div>
      <div class="ring ring-a" data-layout-ignore></div>
      <div class="ring ring-b" data-layout-ignore></div>
      <div class="orb orb-a" data-layout-ignore></div>
      <div class="orb orb-b" data-layout-ignore></div>`,
    backgroundTweens: (durationSec) => [
      `tl.fromTo('.ring-a', { rotation: 0 }, { rotation: 150, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`,
      `tl.fromTo('.ring-b', { rotation: 0 }, { rotation: -120, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`,
      `tl.fromTo('.orb-a', { y: -30, x: 0 }, { y: 40, x: 30, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
      `tl.fromTo('.orb-b', { y: 30, x: 0 }, { y: -40, x: -24, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
    ],
    extraCss: '',
  },
  'tech-blueprint': {
    id: 'tech-blueprint',
    vars: {
      '--bg':
        'radial-gradient(80% 60% at 20% 10%, #0B2A4A 0%, transparent 60%), linear-gradient(160deg, #04101E 0%, #06182B 55%, #030A14 100%)',
      '--paper': '#E6F6FF',
      '--muted': 'rgba(186, 230, 253, 0.82)',
      '--card-bg': 'rgba(5, 18, 34, 0.78)',
      '--card-border': 'rgba(56, 189, 248, 0.28)',
      '--card-radius': '14px',
      '--pill-bg': 'rgba(4, 16, 30, 0.82)',
      '--pill-border': 'rgba(56, 189, 248, 0.35)',
      '--pill-text': '#E6F6FF',
      '--grid-color': 'rgba(56, 189, 248, 0.16)',
      '--grid-size': '80px',
      '--bar-to': '#BAE6FD',
    },
    accent: (theme, fallback) => pickAccent(TECH_ACCENTS, '#38BDF8', theme) ?? fallback,
    backgroundHtml: `<div class="grid" data-layout-ignore></div>
      <div class="bp-corner bp-tl" data-layout-ignore></div>
      <div class="bp-corner bp-tr" data-layout-ignore></div>
      <div class="bp-corner bp-bl" data-layout-ignore></div>
      <div class="bp-corner bp-br" data-layout-ignore></div>
      <div class="bp-scan" data-layout-ignore></div>`,
    backgroundTweens: (durationSec, _short, height) => [
      `tl.fromTo('.bp-scan', { y: -40 }, { y: ${height}, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`,
    ],
    extraCss: `
      .style-tech-blueprint .grid { opacity: 0.9; }
      .bp-corner { position: absolute; z-index: 0; width: 72px; height: 72px; border: 3px solid rgba(56, 189, 248, 0.55); }
      .bp-tl { top: 24px; left: 24px; border-right: 0; border-bottom: 0; }
      .bp-tr { top: 24px; right: 24px; border-left: 0; border-bottom: 0; }
      .bp-bl { bottom: 24px; left: 24px; border-right: 0; border-top: 0; }
      .bp-br { bottom: 24px; right: 24px; border-left: 0; border-top: 0; }
      .bp-scan { position: absolute; left: 0; right: 0; top: 0; height: 2px; z-index: 0; background: linear-gradient(90deg, transparent, rgba(56, 189, 248, 0.65), transparent); }
      .style-tech-blueprint .headline { letter-spacing: -0.02em; text-transform: uppercase; }
      .style-tech-blueprint .row-num { font-size: 48px; }
    `,
  },
  'clean-vector': {
    id: 'clean-vector',
    vars: {
      '--bg': 'linear-gradient(150deg, #F6F1E7 0%, #EFE9DA 60%, #E7E0CF 100%)',
      '--paper': '#15171C',
      '--muted': '#4B5563',
      '--card-bg': '#FFFFFF',
      '--card-border': 'rgba(21, 23, 28, 0.16)',
      '--card-radius': '22px',
      '--pill-bg': '#15171C',
      '--pill-border': 'transparent',
      '--pill-text': '#F9F7EF',
      '--grid-color': 'rgba(21, 23, 28, 0.05)',
      '--grid-size': '160px',
      '--bar-to': 'rgba(255, 255, 255, 0.7)',
    },
    accent: (theme, fallback) => pickAccent(CLEAN_ACCENTS, fallback, theme),
    backgroundHtml: `<div class="grid" data-layout-ignore></div>
      <div class="cv-blob cv-a" data-layout-ignore></div>
      <div class="cv-blob cv-b" data-layout-ignore></div>
      <div class="cv-blob cv-c" data-layout-ignore></div>`,
    backgroundTweens: (durationSec) => [
      `tl.fromTo('.cv-a', { y: -20, x: 0 }, { y: 24, x: 20, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
      `tl.fromTo('.cv-b', { y: 16, x: 0 }, { y: -22, x: -18, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
      `tl.fromTo('.cv-c', { y: 10, x: 0 }, { y: -14, x: 12, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
    ],
    extraCss: `
      .style-clean-vector .grid { opacity: 0.7; }
      .cv-blob { position: absolute; z-index: 0; border-radius: 50%; opacity: 0.16; }
      .cv-a { width: 520px; height: 520px; right: -160px; top: -140px; background: #2F6BFF; }
      .cv-b { width: 420px; height: 420px; left: -160px; bottom: 260px; background: #FF7A1A; }
      .cv-c { width: 300px; height: 300px; right: 60px; bottom: 80px; background: #19A974; }
      .style-clean-vector .headline { text-shadow: none; }
      .style-clean-vector .row, .style-clean-vector .stat { box-shadow: 0 8px 0 rgba(21, 23, 28, 0.08); }
      .style-clean-vector .eyebrow { border-radius: 8px; border: 2px solid var(--accent); background: rgba(255, 255, 255, 0.75); }
      .style-clean-vector .row-bar { background: rgba(21, 23, 28, 0.1); }
    `,
  },
  'editorial-news': {
    id: 'editorial-news',
    vars: {
      '--bg': 'linear-gradient(180deg, #F5F1E7 0%, #EFE9DB 100%)',
      '--paper': '#121212',
      '--muted': '#3F3F46',
      '--card-bg': '#FFFDF8',
      '--card-border': '#121212',
      '--card-radius': '4px',
      '--pill-bg': '#121212',
      '--pill-border': 'transparent',
      '--pill-text': '#F7F3E8',
      '--grid-color': 'rgba(18, 18, 18, 0.12)',
      '--grid-size': '10px',
      '--bar-to': '#121212',
    },
    accent: (theme, fallback) => pickAccent(NEWS_ACCENTS, '#D7263D', theme) ?? fallback,
    backgroundHtml: `<div class="grid ed-halftone" data-layout-ignore></div>
      <div class="ed-rule ed-top" data-layout-ignore></div>
      <div class="ed-rule ed-bottom" data-layout-ignore></div>`,
    backgroundTweens: () => [
      `tl.fromTo('.ed-top', { scaleX: 0 }, { scaleX: 1, duration: 0.8, ease: 'power3.out' }, 0);`,
    ],
    extraCss: `
      .style-editorial-news .grid { opacity: 0.55; background-image: radial-gradient(rgba(18, 18, 18, 0.2) 1px, transparent 1.5px); background-size: 10px 10px; }
      .ed-rule { position: absolute; left: 0; right: 0; height: 10px; z-index: 0; background: #121212; transform-origin: 0 50%; }
      .ed-top { top: 0; }
      .ed-bottom { bottom: 0; }
      .style-editorial-news .headline { text-transform: uppercase; letter-spacing: -0.01em; text-shadow: none; }
      .style-editorial-news .row { border-width: 2px; box-shadow: 4px 4px 0 #121212; }
      .style-editorial-news .stat { border-width: 2px; box-shadow: 4px 4px 0 #121212; }
      .style-editorial-news .eyebrow { border-radius: 2px; border: 2px solid #121212; background: #FFFDF8; }
      .style-editorial-news .row-bar { background: rgba(18, 18, 18, 0.12); }
      .style-editorial-news .row-bar-fill { background: var(--accent); }
    `,
  },
  'kinetic-shorts': {
    id: 'kinetic-shorts',
    vars: {
      '--bg': 'linear-gradient(135deg, #08080A 0%, #101014 100%)',
      '--paper': '#F8FAFC',
      '--muted': 'rgba(226, 232, 240, 0.8)',
      '--card-bg': 'rgba(10, 10, 14, 0.84)',
      '--card-border': 'rgba(245, 255, 59, 0.42)',
      '--card-radius': '12px',
      '--pill-bg': '#F5FF3B',
      '--pill-border': 'transparent',
      '--pill-text': '#0A0A0A',
      '--grid-color': 'rgba(255, 61, 129, 0.12)',
      '--grid-size': '90px',
      '--bar-to': '#FF3D81',
    },
    accent: (theme, fallback) => pickAccent(SHORTS_ACCENTS, fallback, theme),
    backgroundHtml: `<div class="grid" data-layout-ignore></div>
      <div class="ks-block ks-a" data-layout-ignore></div>
      <div class="ks-block ks-b" data-layout-ignore></div>
      <div class="ks-stripe" data-layout-ignore></div>`,
    backgroundTweens: (durationSec) => [
      `tl.fromTo('.ks-a', { rotation: -8, x: -20 }, { rotation: -2, x: 20, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
      `tl.fromTo('.ks-b', { rotation: 6, y: 0 }, { rotation: 12, y: -30, duration: ${durationSec.toFixed(3)}, ease: 'sine.inOut' }, 0);`,
      `tl.fromTo('.ks-stripe', { x: -80 }, { x: 40, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`,
    ],
    extraCss: `
      .ks-block { position: absolute; z-index: 0; border-radius: 28px; opacity: 0.9; }
      .ks-a { width: 460px; height: 220px; right: -150px; top: 130px; background: #F5FF3B; transform: rotate(-8deg); opacity: 0.14; }
      .ks-b { width: 420px; height: 190px; left: -160px; bottom: 360px; background: #FF3D81; transform: rotate(6deg); opacity: 0.16; }
      .ks-stripe { position: absolute; z-index: 0; left: -120px; right: -120px; top: 58%; height: 36px; background: repeating-linear-gradient(90deg, rgba(245, 255, 59, 0.22) 0 28px, transparent 28px 56px); transform: rotate(-8deg); }
      .style-kinetic-shorts .headline { letter-spacing: -0.04em; }
      .style-kinetic-shorts .row { border-radius: 12px; }
      .style-kinetic-shorts .stat { border-radius: 12px; }
      .style-kinetic-shorts .eyebrow { border-radius: 8px; }
      .style-kinetic-shorts .series, .style-kinetic-shorts .counter { background: var(--pill-bg); color: var(--pill-text); }
      .style-kinetic-shorts .series-dot { background: #0A0A0A; box-shadow: none; }
    `,
  },
};

const CONTENT_KEYWORDS: Array<{ style: ResolvedAnimatedStyle; pattern: RegExp }> = [
  {
    style: 'tech-blueprint',
    pattern:
      /\b(ai|artificial|software|app|code|coding|chip|processor|robot|cloud|server|cyber|hack|hacking|hacker|algorithm|machine learning|llm|internet|router|wifi|password|passkey|security|tech|technology|gadget|smartphone)\b/i,
  },
  {
    style: 'data-poster',
    pattern:
      /\b(ipo|stock|stocks|share|market|revenue|profit|finance|financial|bank|money|cash|rupee|tax|gst|budget|company|business|brewery|breweries|brand|contract|sales|economy|investment|fund|valuation|merger|acquisition|price|cost)\b/i,
  },
  {
    style: 'clean-vector',
    pattern:
      /\b(science|space|planet|galaxy|physics|chemistry|biology|health|brain|body|climate|energy|ocean|animal|evolution|vaccine|medicine|dna|study|research)\b/i,
  },
  {
    style: 'editorial-news',
    pattern:
      /\b(news|election|government|minister|policy|politics|war|country|countries|map|world|global|geopolitic|report|investigation|scam|fraud|crime)\b/i,
  },
];

/**
 * Pick an animated style from the topic's content type. Explicit choices win; auto counts
 * keyword hits across the script and the chapter icon themes, and falls back to the data
 * poster for long videos and kinetic shorts for short ones.
 */
export function resolveAnimatedStyle(
  style: AnimatedStyleId | undefined,
  script: TopicScript,
  chapters: TopicChapter[],
  format: JobFormat,
): ResolvedAnimatedStyle {
  if (style && style !== 'auto') return style;
  const text = [
    script.title,
    script.hook,
    script.cta,
    ...script.scenes.map((scene) => `${scene.onScreenText} ${scene.narration}`),
    ...chapters.map((chapter) => `${chapter.title} ${chapter.iconText}`),
  ].join(' ');
  let best: ResolvedAnimatedStyle | null = null;
  let bestScore = 0;
  for (const entry of CONTENT_KEYWORDS) {
    const matches = text.match(new RegExp(entry.pattern.source, 'gi'));
    const score = matches ? matches.length : 0;
    if (score > bestScore) {
      best = entry.style;
      bestScore = score;
    }
  }
  if (best) return best;
  const icons = new Set(chapters.map((chapter) => chapter.icon));
  if (icons.has('money') || icons.has('news')) return 'data-poster';
  if (icons.has('ai') || icons.has('router') || icons.has('shield') || icons.has('bolt')) return 'tech-blueprint';
  if (icons.has('star') || icons.has('check') || icons.has('calendar')) return 'clean-vector';
  return format === 'short' ? 'kinetic-shorts' : 'data-poster';
}

interface ChartRow {
  numberText: string;
  numeric: number | null;
  label: string;
  pct: number;
}

interface ChapterContent {
  points: string[];
  stat?: { value: string; label: string };
  rows: ChartRow[];
}

function parseLeadingNumber(text: string): { value: number; rest: string } | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]!.replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  return { value, rest: match[2]!.trim() };
}

function chapterContent(chapter: TopicChapter, script: TopicScript, short: boolean): ChapterContent {
  if (chapter.kind !== 'scene' || chapter.sceneIndex === undefined) {
    return { points: [], rows: [] };
  }
  const scene = script.scenes[chapter.sceneIndex];
  if (!scene) return { points: [], rows: [] };
  const maxPoints = short ? 3 : 4;
  const points = (scene.keyPoints ?? [])
    .map((point) => truncate(point.trim(), 58))
    .filter(Boolean)
    .slice(0, maxPoints);
  const stat =
    scene.stat && scene.stat.value.trim() && scene.stat.label.trim()
      ? { value: scene.stat.value.trim(), label: scene.stat.label.trim() }
      : undefined;
  const parsed = points.map((point) => parseLeadingNumber(point));
  const numericCount = parsed.filter((entry) => entry !== null).length;
  const useNumeric = numericCount >= 2;
  const values = parsed.map((entry) => (entry ? entry.value : 1));
  const maxValue = useNumeric ? Math.max(...values, 1) : 1;
  const rows: ChartRow[] = points.map((point, index) => {
    const entry = parsed[index];
    if (useNumeric) {
      const value = entry ? entry.value : 1;
      return {
        numberText: String(value),
        numeric: value,
        label: entry ? entry.rest || point : point,
        pct: Math.max(8, Math.round((value / maxValue) * 100)),
      };
    }
    return {
      numberText: String(index + 1).padStart(2, '0'),
      numeric: null,
      label: point,
      pct: 100,
    };
  });
  return stat ? { points, stat, rows } : { points, rows };
}

interface WordTiming {
  startSec: number;
  endSec: number;
}

function wordTimings(cue: CaptionCue): WordTiming[] {
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  const weights = words.map((word) => Math.max(1, word.length + 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const duration = Math.max(0.05, cue.endSec - cue.startSec);
  let cursor = cue.startSec;
  return words.map((_, index) => {
    const startSec = cursor;
    const endSec =
      index === words.length - 1 ? cue.endSec : cursor + (weights[index] / total) * duration;
    cursor = endSec;
    return { startSec, endSec };
  });
}

function renderCaptionCue(cue: CaptionCue, index: number, accent: string): string {
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  const wordHtml = words
    .map(
      (word, wordIndex) =>
        `<span class="w" id="cw-${index}-${wordIndex}"><span class="base">${escapeHtml(
          word,
        )}</span><span class="lit">${escapeHtml(word)}</span></span>`,
    )
    .join('');
  return `<div class="cap clip" id="cap-${index}" data-start="${cue.startSec.toFixed(
    3,
  )}" data-duration="${(cue.endSec - cue.startSec).toFixed(3)}" data-track-index="8" data-layout-allow-overlap style="--cap-accent:${accent}"><div class="cap-box${
    cue.text.length > 54 ? ' compact' : ''
  }" id="cap-box-${index}" data-layout-allow-overlap>${wordHtml}</div></div>`;
}

function motifHtml(chapter: TopicChapter, index: number): string {
  const glyph = chapter.kind === 'hook' ? '?' : chapter.kind === 'cta' ? '↗' : String(index).padStart(2, '0');
  return `<div class="motif" id="motif-${index}">
        <div class="motif-ring" id="motif-ring-${index}"></div>
        <div class="motif-glyph" id="motif-glyph-${index}">${glyph}</div>
      </div>`;
}

/**
 * Animated-style topic composition: a code-drawn data/finance explainer in the
 * spirit of the explainer-video templates. Five visual styles are available (data
 * poster, tech blueprint, clean vector, editorial news, kinetic shorts); `auto`
 * picks one from the topic's content type. Big kinetic type, count-up numbers and
 * bars parsed from the script's key points, chapter rail, progress bar and
 * word-highlighted captions. No photos or network assets.
 */
export function buildTopicAnimatedHtml(opts: TopicAnimatedOptions): string {
  const { script, chapters, format, width, height, durationSec } = opts;
  const short = height > width;
  const resolvedStyle = resolveAnimatedStyle(opts.style, script, chapters, format);
  const cfg = STYLE_CONFIGS[resolvedStyle];
  const cues = normalizeCaptionCues(opts.captions)
    .map((cue) => ({
      ...cue,
      startSec: Math.max(0, Math.min(cue.startSec, durationSec)),
      endSec: Math.max(0, Math.min(cue.endSec, durationSec)),
    }))
    .filter((cue) => cue.endSec - cue.startSec >= 0.05);
  const accentForCue = (startSec: number): string => {
    const chapter = chapters.find((item) => startSec >= item.startSec && startSec < item.endSec);
    return chapter ? cfg.accent(chapter.icon, chapter.accent) : cfg.accent('star', '#FFCF49');
  };
  const accents = chapters.map((chapter) => cfg.accent(chapter.icon, chapter.accent));
  const accent = accents[0] ?? '#FFCF49';
  const tl: string[] = [];
  const add = (line: string) => tl.push(line);

  add(
    `tl.fromTo('#progress-fill', { scaleX: 0 }, { scaleX: 1, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`,
  );
  for (const line of cfg.backgroundTweens(durationSec, short, height)) add(line);

  chapters.forEach((chapter, index) => {
    const start = chapter.startSec;
    const end = chapter.endSec;
    const dur = Math.max(0.1, end - start);
    const title = titleForChapter(chapter);
    const words = title.split(/\s+/).filter(Boolean);
    const content = chapterContent(chapter, script, short);

    add(
      `tl.fromTo('#b-${index} .beat-inner', { opacity: 0 }, { opacity: 1, duration: 0.16, ease: 'power1.out' }, ${start.toFixed(
        3,
      )});`,
    );
    add(
      `tl.fromTo('#ey-${index}', { opacity: 0, x: -26 }, { opacity: 1, x: 0, duration: 0.4, ease: 'power3.out' }, ${(
        start + 0.05
      ).toFixed(3)});`,
    );
    words.forEach((_, wordIndex) => {
      add(
        `tl.fromTo('#hl-${index} .hl:nth-child(${wordIndex + 1})', { opacity: 0, y: 48, rotation: 2 }, { opacity: 1, y: 0, rotation: 0, duration: 0.46, ease: 'back.out(1.4)' }, ${(
          start + 0.08 + wordIndex * 0.05
        ).toFixed(3)});`,
      );
    });
    if (content.stat) {
      add(
        `tl.fromTo('#stat-${index}', { opacity: 0, scale: 0.84, y: 16 }, { opacity: 1, scale: 1, y: 0, duration: 0.44, ease: 'back.out(1.5)' }, ${(
          start + 0.3
        ).toFixed(3)});`,
      );
    }
    if (content.rows.length > 0) {
      content.rows.forEach((row, rowIndex) => {
        const at = start + 0.34 + rowIndex * 0.12;
        add(
          `tl.fromTo('#row-${index}-${rowIndex}', { opacity: 0, x: 34 }, { opacity: 1, x: 0, duration: 0.38, ease: 'power3.out' }, ${at.toFixed(
            3,
          )});`,
        );
        add(
          `tl.fromTo('#bar-${index}-${rowIndex}', { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: 'power2.out' }, ${(
            at + 0.12
          ).toFixed(3)});`,
        );
        if (row.numeric !== null) {
          add(
            `(function(){ const c = { v: 0 }; tl.to(c, { v: ${row.numeric}, duration: 0.7, ease: 'power2.out', onUpdate: function(){ const el = document.getElementById('num-${index}-${rowIndex}'); if (el) el.textContent = String(Math.round(c.v)); } }, ${(
              at + 0.08
            ).toFixed(3)}); })();`,
          );
        }
      });
    } else if (content.stat) {
      add(
        `tl.fromTo('#stat-${index}', { scale: 0.84 }, { scale: 1.04, duration: 0.5, ease: 'back.out(1.6)' }, ${(
          start + 0.34
        ).toFixed(3)});`,
      );
    } else {
      add(
        `tl.fromTo('#motif-${index}', { opacity: 0, scale: 0.78, rotation: -8 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.55, ease: 'back.out(1.4)' }, ${(
          start + 0.18
        ).toFixed(3)});`,
      );
      add(
        `tl.fromTo('#motif-ring-${index}', { rotation: 0, scale: 0.9 }, { rotation: 110, scale: 1.06, duration: ${dur.toFixed(
          3,
        )}, ease: 'none' }, ${start.toFixed(3)});`,
      );
    }
    if (dur > 0.6) {
      add(
        `tl.to('#b-${index} .beat-inner', { opacity: 0, y: -16, duration: 0.16, ease: 'power2.in' }, ${(
          end - 0.18
        ).toFixed(3)});`,
      );
    }
  });

  cues.forEach((cue, cueIndex) => {
    add(
      `tl.fromTo('#cap-box-${cueIndex}', { opacity: 0, y: 14, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.13, ease: 'power2.out' }, ${cue.startSec.toFixed(
        3,
      )});`,
    );
    wordTimings(cue).forEach((timing, wordIndex) => {
      add(
        `tl.to('#cw-${cueIndex}-${wordIndex} .lit', { opacity: 1, duration: 0.01 }, ${timing.startSec.toFixed(
          3,
        )});`,
      );
      add(
        `tl.to('#cw-${cueIndex}-${wordIndex} .lit', { opacity: 0, duration: 0.01 }, ${timing.endSec.toFixed(
          3,
        )});`,
      );
    });
  });
  add(`tl.to({}, { duration: ${durationSec.toFixed(3)} }, 0);`);

  const left = 120;
  const topBarTop = short ? 286 : 40;
  const beatBottom = short ? 880 : 190;
  const captionBottom = short ? 672 : 88;
  const progressBottom = short ? 84 : 28;
  const captionFont = short ? 42 : 40;
  const captionMaxWidth = short ? 920 : 1500;
  const eyebrowFont = short ? 28 : 26;
  const label = truncate(opts.topic?.trim() || script.title, 34);

  const beatsHtml = chapters
    .map((chapter, index) => {
      const start = chapter.startSec;
      const dur = Math.max(0.1, chapter.endSec - start);
      const title = titleForChapter(chapter);
      const size = titleSizeFor(title, short);
      const content = chapterContent(chapter, script, short);
      const chapterAccent = cfg.accent(chapter.icon, chapter.accent);
      const statHtml = content.stat
        ? `<div class="stat" id="stat-${index}"><span class="stat-value">${escapeHtml(
            content.stat.value,
          )}</span><span class="stat-label">${escapeHtml(content.stat.label)}</span></div>`
        : '';
      const rowsHtml = content.rows
        .map(
          (row, rowIndex) =>
            `<div class="row" id="row-${index}-${rowIndex}"><div class="row-top"><span class="row-num" id="num-${index}-${rowIndex}">${escapeHtml(
              row.numberText,
            )}</span><span class="row-label">${escapeHtml(
              row.label,
            )}</span></div><div class="row-bar"><span class="row-bar-fill" id="bar-${index}-${rowIndex}" style="width:${row.pct}%"></span></div></div>`,
        )
        .join('');
      const visual = rowsHtml ? `<div class="chart" id="chart-${index}">${rowsHtml}</div>` : motifHtml(chapter, index);
      return `<section class="beat clip" id="b-${index}" data-start="${start.toFixed(
        3,
      )}" data-duration="${dur.toFixed(3)}" data-track-index="4" data-layout-allow-overlap style="--accent:${chapterAccent}">
        <div class="beat-inner" id="bi-${index}">
          <div class="col-left">
            <div class="eyebrow" id="ey-${index}"><span class="eyebrow-dot"></span>${escapeHtml(chapter.label)}</div>
            <h1 class="headline" id="hl-${index}" style="--title-size:${size}px">${headlineHtml(title)}</h1>
            ${statHtml}
          </div>
          <div class="col-right">${visual}</div>
        </div>
      </section>`;
    })
    .join('\n      ');

  const countersHtml = chapters
    .map((chapter, index) => {
      const start = chapter.startSec;
      const dur = Math.max(0.1, chapter.endSec - start);
      return `<div class="counter clip" id="counter-${index}" data-start="${start.toFixed(
        3,
      )}" data-duration="${dur.toFixed(3)}" data-track-index="10">${escapeHtml(chapter.label)}</div>`;
    })
    .join('\n      ');

  const captionsHtml = cues
    .map((cue, index) => renderCaptionCue(cue, index, accentForCue(cue.startSec)))
    .join('\n        ');

  const varsCss = Object.entries(cfg.vars)
    .map(([key, value]) => `      ${key}: ${value};`)
    .join('\n');

  const style = `
      @font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; }
      @font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-ExtraBold.ttf') format('truetype'); font-weight: 800; }
      @font-face { font-family: 'Noto Sans Devanagari'; src: url('assets/fonts/NotoSansDevanagari-Bold.ttf') format('truetype'); font-weight: 700; }
      :root {
        --accent: ${accent};
        --font: ${FONT_DISPLAY};
${varsCss}
      }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: #0E0D17; }
      body { font-family: var(--font); color: var(--paper); -webkit-font-smoothing: antialiased; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: var(--bg); }
      .bg { position: absolute; inset: 0; z-index: 0; background: var(--bg); }
      .grid { position: absolute; inset: 0; z-index: 0; opacity: 0.22; background-image: linear-gradient(var(--grid-color) 1px, transparent 1px), linear-gradient(90deg, var(--grid-color) 1px, transparent 1px); background-size: var(--grid-size) var(--grid-size); }
      .ring { position: absolute; z-index: 0; border-radius: 50%; border: 2px solid rgba(255, 207, 73, 0.22); }
      .ring-a { width: ${short ? 980 : 860}px; height: ${short ? 980 : 860}px; right: ${short ? -420 : -260}px; top: ${short ? 120 : -300}px; }
      .ring-a::after { content: ''; position: absolute; inset: 70px; border-radius: 50%; border: 2px dashed rgba(56, 189, 248, 0.24); }
      .ring-b { width: ${short ? 720 : 640}px; height: ${short ? 720 : 640}px; left: ${short ? -300 : -220}px; bottom: ${short ? 360 : -260}px; border-color: rgba(255, 90, 110, 0.2); }
      .ring-b::after { content: ''; position: absolute; inset: 64px; border-radius: 50%; border: 2px dashed rgba(255, 207, 73, 0.18); }
      .orb { position: absolute; z-index: 0; border-radius: 50%; filter: blur(2px); }
      .orb-a { width: ${short ? 260 : 220}px; height: ${short ? 260 : 220}px; right: ${short ? 60 : 160}px; top: ${short ? 420 : 120}px; background: radial-gradient(circle at 35% 30%, #FFCF49 0%, #EA2643 55%, transparent 72%); opacity: 0.32; }
      .orb-b { width: ${short ? 220 : 180}px; height: ${short ? 220 : 180}px; left: ${short ? 40 : 110}px; bottom: ${short ? 520 : 140}px; background: radial-gradient(circle at 60% 40%, #38BDF8 0%, #A78BFA 55%, transparent 74%); opacity: 0.28; }
      .series { position: absolute; top: ${topBarTop}px; left: ${left}px; z-index: 10; display: flex; align-items: center; gap: 14px; padding: 6px 18px 6px 14px; border-radius: 999px; background: var(--pill-bg); border: 1px solid var(--pill-border); font-weight: 700; font-size: ${eyebrowFont}px; letter-spacing: 0.16em; text-transform: uppercase; color: var(--pill-text); }
      .series-dot { width: 12px; height: 12px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 18px var(--accent); }
      .counter { position: absolute; top: ${topBarTop - 6}px; right: ${left}px; z-index: 10; padding: 6px 16px; border-radius: 999px; background: var(--pill-bg); border: 1px solid var(--pill-border); font-weight: 700; font-size: ${eyebrowFont}px; letter-spacing: 0.14em; color: var(--pill-text); }
      .beat { position: absolute; inset: 0; z-index: 6; display: flex; align-items: flex-end; padding: 0 ${left}px ${beatBottom}px; }
      .beat-inner { width: 100%; display: flex; flex-direction: column; gap: ${short ? 26 : 40}px; align-items: stretch; }
      .format-long .beat-inner { flex-direction: row; align-items: flex-end; gap: 64px; }
      .col-left { width: 100%; ${short ? '' : 'flex: 1.05;'} }
      .col-right { width: 100%; ${short ? '' : 'flex: 0.95;'} }
      .eyebrow { display: inline-flex; align-items: center; gap: 14px; margin-bottom: ${short ? 18 : 16}px; padding: 7px 16px 7px 12px; border-radius: 999px; background: var(--card-bg); font-weight: 700; font-size: ${eyebrowFont}px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--accent); }
      .eyebrow-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
      .headline { font-weight: 800; font-size: var(--title-size); line-height: 0.98; letter-spacing: -0.035em; color: var(--paper); text-shadow: 0 6px 18px rgba(0, 0, 0, 0.8); }
      .hl { display: inline-block; }
      .hl.accent { color: var(--accent); }
      .stat { display: inline-flex; align-items: baseline; gap: 18px; margin-top: ${short ? 18 : 18}px; padding: ${short ? '14px 24px' : '12px 22px'}; border-radius: var(--card-radius); border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent); background: var(--card-bg); }
      .stat-value { font-weight: 800; font-size: ${short ? 78 : 72}px; color: var(--accent); line-height: 0.9; letter-spacing: -0.03em; }
      .stat-label { font-weight: 700; font-size: ${short ? 26 : 24}px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
      .chart { display: flex; flex-direction: column; gap: ${short ? 12 : 14}px; }
      .row { padding: ${short ? '12px 18px 14px' : '12px 18px 14px'}; border-radius: var(--card-radius); border: 1px solid var(--card-border); background: var(--card-bg); }
      .row-top { display: flex; align-items: baseline; gap: 16px; }
      .row-num { font-weight: 800; font-size: ${short ? 54 : 50}px; line-height: 1; letter-spacing: -0.04em; color: var(--accent); min-width: ${short ? 78 : 74}px; }
      .row-label { font-weight: 700; font-size: ${short ? 27 : 25}px; line-height: 1.15; color: var(--paper); }
      .row-bar { display: block; margin-top: 10px; height: 8px; border-radius: 999px; background: rgba(128, 128, 128, 0.25); overflow: hidden; }
      .row-bar-fill { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--accent), var(--bar-to)); transform-origin: 0 50%; }
      .motif { position: relative; width: ${short ? 320 : 300}px; height: ${short ? 320 : 300}px; margin: 0 auto; display: flex; align-items: center; justify-content: center; }
      .motif-ring { position: absolute; inset: 0; border-radius: 50%; border: 3px dashed color-mix(in srgb, var(--accent) 60%, transparent); }
      .motif-ring::after { content: ''; position: absolute; inset: 22px; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--accent) 35%, transparent); }
      .motif-glyph { position: relative; z-index: 1; font-weight: 800; font-size: ${short ? 190 : 170}px; line-height: 1; letter-spacing: -0.05em; color: var(--accent); text-shadow: 0 8px 30px rgba(0, 0, 0, 0.7); }
      .cap { position: absolute; left: 0; right: 0; bottom: ${captionBottom}px; z-index: 9; display: flex; justify-content: center; padding: 0 ${short ? 84 : 120}px; }
      .cap-box { max-width: ${captionMaxWidth}px; text-align: center; padding: ${short ? '14px 24px 16px' : '12px 22px 14px'}; border-radius: 18px; background: rgba(3, 7, 18, 0.84); border: 1px solid rgba(255, 255, 255, 0.08); font-weight: 700; font-size: ${captionFont}px; line-height: 1.24; letter-spacing: -0.005em; color: #f8fafc; }
      .cap-box.compact { font-size: ${short ? 38 : 36}px; }
      .w { position: relative; display: inline-block; white-space: pre; }
      .w + .w { margin-left: 0.24em; }
      .lit { position: absolute; left: 0; top: 0; color: var(--cap-accent, var(--accent)); opacity: 0; }
      .progress { position: absolute; left: 0; right: 0; bottom: ${progressBottom}px; z-index: 10; height: 6px; background: rgba(128, 128, 128, 0.3); }
      .progress-fill { width: 100%; height: 100%; background: linear-gradient(90deg, #FFCF49, #FF5A6E, #A78BFA, #38BDF8); transform-origin: 0 50%; }
      .grain { position: absolute; inset: 0; z-index: 12; opacity: 0.05; pointer-events: none; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='160' height='160' filter='url(%23n)' opacity='0.55'/></svg>"); }
${cfg.extraCss}
  `;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${width}, height=${height}" />
<title>Cutloom topic animated</title>
<script src="assets/vendor/gsap.min.js"></script>
<style>${style}</style>
</head>
<body>
<div id="root" class="format-${format} style-${resolvedStyle}" data-composition-id="main" data-start="0" data-duration="${durationSec.toFixed(
    3,
  )}" data-width="${width}" data-height="${height}">
      <div class="bg"></div>
      ${cfg.backgroundHtml}
      ${beatsHtml}
      <div class="series clip" id="series-bar" data-start="0" data-duration="${durationSec.toFixed(
        3,
      )}" data-track-index="10"><span class="series-dot"></span>${escapeHtml(label)}</div>
      ${countersHtml}
      <div class="progress clip" id="progress" data-start="0" data-duration="${durationSec.toFixed(
        3,
      )}" data-track-index="10"><div class="progress-fill" id="progress-fill"></div></div>
      <div id="captions" data-track-kind="captions">
        ${captionsHtml}
      </div>
      <div class="grain" data-layout-ignore></div>
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${tl.join('\n')}
window.__timelines['main'] = tl;
tl.seek(0);
</script>
</body>
</html>
`;
}
