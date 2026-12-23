import type { CaptionCue, JobFormat, TopicScript } from '@video-workflow/core/domain';
import { normalizeCaptionCues } from '@video-workflow/core/domain';
import {
  buildTopicChapters,
  type IconTheme,
  type TopicChapter,
} from './topicGraphics';

export interface TopicHyperframeOptions {
  script: TopicScript;
  captions: CaptionCue[];
  format: JobFormat;
  width: number;
  height: number;
  durationSec: number;
  topic?: string;
}

const FONT_DISPLAY = "'Poppins', 'Noto Sans', 'Noto Sans Devanagari', sans-serif";

const ICON_PATHS: Record<IconTheme, string> = {
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  money:
    '<rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 15v2"/>',
  router:
    '<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M1.5 8.8a15 15 0 0 1 21 0"/><path d="M8.5 16.2a5 5 0 0 1 7 0"/><path d="M12 20h.01"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M11 18.5h2"/>',
  mail:
    '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="m3 7 8.3 5.3a1.3 1.3 0 0 0 1.4 0L21 7"/>',
  warning:
    '<path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.8-8.8"/><path d="m15.5 7.5 3 3 2.5-2.5-3-3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  news: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 8h10M7 12h6M7 16h4"/>',
  ai:
    '<path d="m12 3-1.9 5.7a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/><path d="M19 3v4M17 5h4"/>',
  chat:
    '<path d="M21 15a3 3 0 0 1-3 3H8l-5 3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3Z"/><path d="M8 10h.01M12 10h.01M16 10h.01"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4Z"/>',
  star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.9L12 3Z"/>',
};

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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace(/^#/, '');
  const safe = /^[0-9a-fA-F]{6}$/.test(clean) ? clean : 'f59e0b';
  const r = Number.parseInt(safe.slice(0, 2), 16);
  const g = Number.parseInt(safe.slice(2, 4), 16);
  const b = Number.parseInt(safe.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function iconSvg(theme: IconTheme): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[theme]}</svg>`;
}

function titleForChapter(chapter: TopicChapter): string {
  const limit = chapter.kind === 'hook' ? 96 : chapter.kind === 'cta' ? 122 : 86;
  return truncate(chapter.title, limit);
}

function titleSizeFor(text: string, short: boolean): number {
  if (short) {
    if (text.length > 84) return 58;
    if (text.length > 60) return 66;
    if (text.length > 40) return 76;
    return 92;
  }
  if (text.length > 112) return 54;
  if (text.length > 84) return 62;
  if (text.length > 55) return 72;
  return 86;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'your',
  'you',
  'are',
  'was',
  'were',
  'will',
  'have',
  'has',
  'had',
  'not',
  'but',
  'its',
  'their',
  'our',
  'out',
  'into',
  'than',
  'then',
  'when',
  'what',
  'why',
  'how',
  'can',
  'could',
  'should',
  'would',
  'about',
  'after',
  'before',
  'over',
  'under',
  'more',
  'most',
  'new',
  'old',
  'one',
  'two',
  'three',
]);

function highlightIndex(words: string[]): number {
  const numeric = words.findIndex((word) => /[0-9]/.test(word) || /(?:%|x|×)[.,!?]*$/i.test(word));
  if (numeric >= 0) return numeric;
  let best = -1;
  let bestLength = 0;
  words.forEach((word, index) => {
    const clean = word.replace(/[^\p{L}]/gu, '');
    if (clean.length >= 5 && !STOP_WORDS.has(clean.toLowerCase()) && clean.length > bestLength) {
      best = index;
      bestLength = clean.length;
    }
  });
  return best;
}

function headlineHtml(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const highlight = highlightIndex(words);
  return words
    .map((word, index) => {
      const cls = index === highlight ? 'hw hl' : 'hw';
      return `<span class="${cls}">${escapeHtml(word)}</span>`;
    })
    .join(' ');
}

interface CaptionWordTiming {
  startSec: number;
  endSec: number;
}

function captionWordTimings(cue: CaptionCue): CaptionWordTiming[] {
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const weights = words.map((word) => Math.max(1, word.length + 1));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const duration = Math.max(0.05, cue.endSec - cue.startSec);
  let cursor = cue.startSec;
  return words.map((_, index) => {
    const startSec = cursor;
    const endSec =
      index === words.length - 1
        ? cue.endSec
        : cursor + (weights[index] / totalWeight) * duration;
    cursor = endSec;
    return { startSec, endSec };
  });
}

function renderCaptionCue(
  cue: CaptionCue,
  index: number,
  accent: string,
): string {
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  const duration = Math.max(0.05, cue.endSec - cue.startSec);
  const compact = cue.text.length > 54;
  const wordHtml = words
    .map(
      (word, wordIndex) =>
        `<span class="word" id="cw-${index}-${wordIndex}"><span class="base">${escapeHtml(
          word,
        )}</span><span class="lit">${escapeHtml(word)}</span></span>`,
    )
    .join('');
  return `<div class="caption clip" id="cap-${index}" data-start="${cue.startSec.toFixed(
    3,
  )}" data-duration="${duration.toFixed(3)}" style="--cap-accent:${accent}"><div class="caption-box${
    compact ? ' compact' : ''
  }" id="cap-box-${index}" data-layout-allow-overlap>${wordHtml}</div></div>`;
}

function chapterPoints(
  chapter: TopicChapter,
  script: TopicScript,
): { points: string[]; stat?: { value: string; label: string } } {
  if (chapter.kind !== 'scene' || chapter.sceneIndex === undefined) return { points: [] };
  const scene = script.scenes[chapter.sceneIndex];
  if (!scene) return { points: [] };
  const given = (scene.keyPoints ?? [])
    .map((point) => truncate(point.trim(), 62))
    .filter(Boolean)
    .slice(0, 4);
  const points = given;
  const stat =
    scene.stat && scene.stat.value.trim() && scene.stat.label.trim()
      ? { value: scene.stat.value.trim(), label: scene.stat.label.trim() }
      : undefined;
  return stat ? { points, stat } : { points };
}

function renderChapter(
  chapter: TopicChapter,
  index: number,
  script: TopicScript,
  short: boolean,
): string {
  const title = titleForChapter(chapter);
  const size = titleSizeFor(title, short);
  const { points, stat } = chapterPoints(chapter, script);
  const heroClass = stat ? 'hero-card stat-card' : 'hero-card icon-card';
  const heroContent = stat
    ? `<div class="hero-glow"></div><div class="stat-icon">${iconSvg(chapter.icon)}</div><div class="stat-value" id="stat-${index}">${escapeHtml(
        stat.value,
      )}</div><div class="stat-label">${escapeHtml(stat.label)}</div>`
    : `<div class="hero-glow"></div><div class="medallion-ring"></div><div class="medallion"><div class="medallion-inner">${iconSvg(
        chapter.icon,
      )}</div></div><div class="spark spark-1"></div><div class="spark spark-2"></div><div class="spark spark-3"></div>`;

  const lede =
    chapter.kind === 'hook' && script.hook.trim() && script.hook.trim() !== title
      ? `<p class="lede" id="lede-${index}">${escapeHtml(truncate(script.hook, 118))}</p>`
      : '';

  const pointHtml = points.length
    ? `<ul class="points" id="points-${index}">${points
        .map(
          (point, pointIndex) =>
            `<li class="point" id="pt-${index}-${pointIndex}"><span class="point-index">${String(
              pointIndex + 1,
            ).padStart(2, '0')}</span><span class="point-text">${escapeHtml(point)}</span></li>`,
        )
        .join('')}</ul>`
    : '';

  const bigNumber =
    chapter.kind === 'scene'
      ? String((chapter.sceneIndex ?? 0) + 1).padStart(2, '0')
      : chapter.kind === 'hook'
        ? '00'
        : 'GO';

  return `<section class="chapter clip" id="ch-${index}" data-start="${chapter.startSec.toFixed(3)}" data-duration="${(
    chapter.endSec - chapter.startSec
  ).toFixed(3)}" style="--accent:${chapter.accent};--accent-soft:${hexToRgba(
    chapter.accent,
    0.18,
  )};--accent-strong:${hexToRgba(chapter.accent, 0.34)}">
    <div class="chapter-tint" style="background:radial-gradient(circle at 82% 18%, ${hexToRgba(
      chapter.accent,
      0.2,
    )} 0%, transparent 46%)"></div>
    <div class="sweep" id="sweep-${index}" data-layout-ignore></div>
    <div class="chapter-inner" id="chi-${index}">
      <div class="big-number" id="bn-${index}" data-layout-ignore>${bigNumber}</div>
      <div class="chapter-head">
        <div class="eyebrow" id="ey-${index}"><span class="eyebrow-dot"></span>${escapeHtml(
          chapter.label,
        )}</div>
        <h1 class="headline" id="hl-${index}" style="--title-size:${size}px">${headlineHtml(title)}</h1>
        <div class="headline-rule" id="rule-${index}"></div>
        ${lede}
      </div>
      <div class="chapter-body">
        <div class="${heroClass}" id="hero-${index}">${heroContent}</div>
        ${pointHtml}
      </div>
    </div>
  </section>`;
}

function sparkHtml(short: boolean): string {
  const count = short ? 10 : 14;
  let out = '';
  for (let index = 0; index < count; index++) {
    const left = (index * 37 + 11) % 92;
    const top = (index * 53 + 17) % 86;
    const size = 3 + (index % 4) * 2;
    out += `<span class="twinkle" id="tw-${index}" style="left:${left}%;top:${top}%;width:${size}px;height:${size}px"></span>`;
  }
  return out;
}

/**
 * Build a self-contained HTML composition for HyperFrames. Everything is vector/text
 * driven so it renders identically on the headless-Chrome worker without image APIs.
 */
export function buildTopicHyperframeHtml(opts: TopicHyperframeOptions): string {
  const { script, format, width, height, durationSec } = opts;
  const short = height > width;
  const chapters = buildTopicChapters(script, durationSec);
  const cues = normalizeCaptionCues(opts.captions)
    .map((cue) => ({
      ...cue,
      startSec: Math.max(0, Math.min(cue.startSec, durationSec)),
      endSec: Math.max(0, Math.min(cue.endSec, durationSec)),
    }))
    .filter((cue) => cue.endSec - cue.startSec >= 0.05);

  const accentForCue = (startSec: number): string => {
    const chapter = chapters.find((item) => startSec >= item.startSec && startSec < item.endSec);
    return chapter?.accent ?? '#f59e0b';
  };
  const globalAccent = chapters[0]?.accent ?? '#22d3ee';
  const tl: string[] = [];
  const add = (line: string) => tl.push(line);

  // Persistent background motion. Paced in short loops so it visibly moves during a chapter.
  const cyclesFor = (cycle: number) => Math.max(1, Math.floor(durationSec / cycle));
  const repeatFor = (cycle: number) => cyclesFor(cycle) - 1;
  add(`tl.to('.orb-a', {x: 200, y: 130, scale: 1.2, duration: 5, yoyo: true, repeat: ${repeatFor(5)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('.orb-b', {x: -180, y: -120, scale: 1.16, duration: 6, yoyo: true, repeat: ${repeatFor(6)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('.orb-c', {x: 170, y: -140, scale: 1.22, duration: 7, yoyo: true, repeat: ${repeatFor(7)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('#bg-grid', {x: 42, y: 32, duration: 4.5, yoyo: true, repeat: ${repeatFor(4.5)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('.beam', {x: 360, y: -180, rotation: 14, scale: 1.08, duration: 8, yoyo: true, repeat: ${repeatFor(8)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('.fs-1', {x: -120, y: 160, rotation: 180, duration: 5, yoyo: true, repeat: ${repeatFor(5)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('.fs-2', {x: 140, y: -120, rotation: -220, duration: 6, yoyo: true, repeat: ${repeatFor(6)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.to('.fs-3', {x: -160, y: -90, rotation: 260, duration: 4, yoyo: true, repeat: ${repeatFor(4)}, ease: 'sine.inOut'}, 0);`);
  add(`tl.fromTo('#progress-fill', {scaleX: 0}, {scaleX: 1, duration: ${durationSec.toFixed(3)}, ease: 'none'}, 0);`);

  // Sparkle twinkles with deterministic timing.
  const twinkleCount = short ? 10 : 14;
  for (let index = 0; index < twinkleCount; index++) {
    const period = 1.8 + (index % 5) * 0.35;
    const repeats = Math.max(1, Math.floor(durationSec / period));
    add(
      `tl.to('#tw-${index}', {opacity: 0.75, scale: 1.4, duration: ${(
        period / 2
      ).toFixed(2)}, yoyo: true, repeat: ${repeats}, ease: 'sine.inOut'}, ${(
        (index * 0.27) %
        Math.max(0.5, durationSec)
      ).toFixed(2)});`,
    );
  }

  // Chapters.
  chapters.forEach((chapter, index) => {
    const start = chapter.startSec;
    const end = chapter.endSec;
    const dur = Math.max(0.1, end - start);
    const title = titleForChapter(chapter);
    const size = titleSizeFor(title, short);
    const titleWords = title.split(/\s+/).filter(Boolean);
    const titleWordCount = titleWords.length;
    const hasHighlight = highlightIndex(titleWords) >= 0;
    const { points, stat } = chapterPoints(chapter, script);
    const heroFloatPairs = Math.max(1, Math.floor((dur - 0.6) / 1.2));
    const dotPairs = Math.max(1, Math.floor((dur - 0.2) / 1.0));
    const highlightPairs = Math.max(1, Math.floor((dur - 0.7) / 1.4));
    const glowPairs = Math.max(1, Math.floor((dur - 0.5) / 1.4));

    // Light sweep across the screen at every chapter start.
    add(
      `tl.fromTo('#sweep-${index}', {x: 0, opacity: 0}, {x: ${width + 560}, opacity: 1, duration: 0.68, ease: 'power2.inOut'}, ${start.toFixed(
        3,
      )});`,
    );
    add(
      `tl.to('#sweep-${index}', {opacity: 0, duration: 0.14, ease: 'power1.out'}, ${(start + 0.58).toFixed(3)});`,
    );

    if (index === 0) {
      add(
        `tl.fromTo('#chi-0', {opacity: 1, y: 18, scale: 0.992}, {opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out'}, 0);`,
      );
    } else {
      add(
        `tl.fromTo('#chi-${index}', {opacity: 0, y: ${short ? 48 : 36}, scale: 0.97}, {opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out'}, ${start.toFixed(
          3,
        )});`,
      );
      add(
        `tl.fromTo('#ey-${index}', {opacity: 0, y: -22}, {opacity: 1, y: 0, duration: 0.35, ease: 'power3.out'}, ${(
          start + 0.04
        ).toFixed(3)});`,
      );
    }
    // Slow zoom through the chapter keeps the frame alive between reveals.
    if (dur > 0.8) {
      add(
        `tl.to('#chi-${index}', {scale: 1.018, duration: ${Math.max(0.2, dur - 0.65).toFixed(
          3,
        )}, ease: 'none'}, ${(start + 0.45).toFixed(3)});`,
      );
    }
    add(
      `tl.fromTo('#ey-${index} .eyebrow-dot', {scale: 1, opacity: 1}, {scale: 1.7, opacity: 0.45, duration: 0.5, yoyo: true, repeat: ${
        dotPairs * 2 - 1
      }, ease: 'sine.inOut'}, ${start.toFixed(3)});`,
    );
    add(
      `tl.fromTo('#bn-${index}', {opacity: 0, scale: 0.82, rotation: -4, y: 36}, {opacity: 1, scale: 1, rotation: 0, y: 0, duration: 1.1, ease: 'power3.out'}, ${(
        start + (index === 0 ? 0.06 : 0.1)
      ).toFixed(3)});`,
    );
    if (dur > 1.3) {
      add(
        `tl.to('#bn-${index}', {y: -28, rotation: ${index % 2 === 0 ? 2 : -2}, scale: 1.04, duration: ${Math.max(
          0.5,
          dur - 1.1,
        ).toFixed(3)}, ease: 'sine.inOut'}, ${(start + 1.15).toFixed(3)});`,
      );
    }
    add(
      `tl.fromTo('#rule-${index}', {scaleX: 0}, {scaleX: 1, duration: 0.5, ease: 'power3.out'}, ${(
        start + (index === 0 ? 0.22 : 0.38)
      ).toFixed(3)});`,
    );
    for (let word = 0; word < titleWordCount; word++) {
      const wordStart = index === 0 ? 0.02 + word * 0.025 : 0.12 + word * 0.04;
      add(
        `tl.fromTo('#hl-${index} .hw:nth-child(${word + 1})', {opacity: ${index === 0 ? 1 : 0}, y: ${
          index === 0 ? 26 : 56
        }, rotation: 2}, {opacity: 1, y: 0, rotation: 0, duration: ${
          index === 0 ? 0.45 : 0.5
        }, ease: 'back.out(1.5)'}, ${(start + wordStart).toFixed(3)});`,
      );
    }
    if (hasHighlight) {
      add(
        `tl.to('#hl-${index} .hl', {scale: 1.08, duration: 0.7, yoyo: true, repeat: ${
          highlightPairs * 2 - 1
        }, ease: 'sine.inOut'}, ${(start + 0.7).toFixed(3)});`,
      );
    }
    if (chapter.kind === 'hook') {
      add(
        `tl.fromTo('#lede-${index}', {opacity: ${index === 0 ? 1 : 0}, y: ${index === 0 ? 8 : 22}}, {opacity: 1, y: 0, duration: 0.45, ease: 'power3.out'}, ${(
          start + (index === 0 ? 0.12 : 0.48)
        ).toFixed(3)});`,
      );
    }
    add(
      `tl.fromTo('#hero-${index}', {opacity: ${index === 0 ? 1 : 0}, y: ${index === 0 ? 22 : 64}, scale: ${
        index === 0 ? 0.97 : 0.92
      }, rotation: ${index % 2 === 0 ? -2 : 2}}, {opacity: 1, y: 0, scale: 1, rotation: 0, duration: ${
        index === 0 ? 0.45 : 0.55
      }, ease: 'back.out(1.6)'}, ${(start + (index === 0 ? 0.06 : 0.24)).toFixed(3)});`,
    );
    add(
      `tl.to('#hero-${index} .hero-glow', {scale: 1.3, opacity: 0.85, duration: 0.7, yoyo: true, repeat: ${
        glowPairs * 2 - 1
      }, ease: 'sine.inOut'}, ${(start + 0.35).toFixed(3)});`,
    );
    if (!stat) {
      add(
        `tl.to('#hero-${index} .medallion', {y: -16, rotation: 4, scale: 1.05, duration: 0.6, yoyo: true, repeat: ${
          heroFloatPairs * 2 - 1
        }, ease: 'sine.inOut'}, ${(start + 0.45).toFixed(3)});`,
      );
      add(
        `tl.to('#hero-${index} .medallion-inner', {scale: 1.08, duration: 0.55, yoyo: true, repeat: ${
          heroFloatPairs * 2 - 1
        }, ease: 'sine.inOut'}, ${(start + 0.5).toFixed(3)});`,
      );
      add(
        `tl.to('#hero-${index} .medallion-ring', {rotation: 360, duration: ${dur.toFixed(
          3,
        )}, ease: 'none'}, ${start.toFixed(3)});`,
      );
      add(
        `tl.fromTo('#hero-${index} .spark', {opacity: 0, scale: 0.2}, {opacity: 0.9, scale: 1, duration: 0.3, stagger: 0.09, ease: 'back.out(2)'}, ${(
          start + 0.55
        ).toFixed(3)});`,
      );
      add(
        `tl.to('#hero-${index} .spark', {opacity: 0.25, duration: 0.8, yoyo: true, repeat: ${Math.max(
          1,
          Math.floor(Math.max(0.5, dur - 0.7) / 0.8),
        )}, ease: 'sine.inOut'}, ${(start + 0.9).toFixed(3)});`,
      );
    } else {
      add(
        `tl.fromTo('#stat-${index}', {opacity: 0, scale: 0.72, y: 28}, {opacity: 1, scale: 1, y: 0, duration: 0.55, ease: 'back.out(1.7)'}, ${(
          start + 0.34
        ).toFixed(3)});`,
      );
      add(
        `tl.to('#stat-${index}', {scale: 1.045, duration: 0.65, yoyo: true, repeat: ${
          heroFloatPairs * 2 - 1
        }, ease: 'sine.inOut'}, ${(start + 0.95).toFixed(3)});`,
      );
      add(
        `tl.to('#hero-${index} .stat-icon', {rotation: 18, scale: 1.16, duration: 1.4, yoyo: true, repeat: ${
          glowPairs * 2 - 1
        }, ease: 'sine.inOut'}, ${(start + 0.4).toFixed(3)});`,
      );
    }
    if (points.length > 0) {
      const revealStart = start + 0.7;
      const lastReveal = Math.max(revealStart, end - 1.8);
      for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
        const at =
          points.length === 1
            ? revealStart
            : revealStart + (pointIndex / (points.length - 1)) * (lastReveal - revealStart);
        add(
          `tl.set('#pt-${index}-${pointIndex}', {opacity: 0, y: 30, scale: 0.96}, ${start.toFixed(3)});`,
        );
        add(
          `tl.to('#pt-${index}-${pointIndex}', {opacity: 1, y: 0, scale: 1, duration: 0.38, ease: 'power3.out'}, ${at.toFixed(
            3,
          )});`,
        );
      }
    }
    if (dur > 0.7) {
      add(
        `tl.to('#chi-${index}', {opacity: 0, y: -34, scale: 0.985, duration: 0.18, ease: 'power2.in'}, ${(
          end - 0.18
        ).toFixed(3)});`,
      );
    }
    void size;
  });

  // Captions: cue pop plus per-word highlight overlay.
  cues.forEach((cue, cueIndex) => {
    const accent = accentForCue(cue.startSec);
    add(
      `tl.fromTo('#cap-box-${cueIndex}', {opacity: 0, y: 24, scale: 0.95}, {opacity: 1, y: 0, scale: 1, duration: 0.16, ease: 'back.out(1.6)'}, ${cue.startSec.toFixed(
        3,
      )});`,
    );
    const timings = captionWordTimings(cue);
    timings.forEach((timing, wordIndex) => {
      add(
        `tl.to('#cw-${cueIndex}-${wordIndex} .lit', {opacity: 1, duration: 0.012, ease: 'none'}, ${timing.startSec.toFixed(
          3,
        )});`,
      );
      add(
        `tl.to('#cw-${cueIndex}-${wordIndex} .lit', {opacity: 0, duration: 0.012, ease: 'none'}, ${timing.endSec.toFixed(
          3,
        )});`,
      );
    });
  });
  add(`tl.to({}, {duration: ${durationSec.toFixed(3)}}, 0);`);

  const captionMarkup = cues
    .map((cue, index) => renderCaptionCue(cue, index, accentForCue(cue.startSec)))
    .join('\n');
  const chaptersMarkup = chapters
    .map((chapter, index) => renderChapter(chapter, index, script, short))
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${width}, height=${height}" />
<script src="vendor/gsap.min.js"></script>
<style>
@font-face { font-family: 'Poppins'; src: url('fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: block; }
@font-face { font-family: 'Poppins'; src: url('fonts/Poppins-ExtraBold.ttf') format('truetype'); font-weight: 800; font-style: normal; font-display: block; }
@font-face { font-family: 'Noto Sans Devanagari'; src: url('fonts/NotoSansDevanagari-Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: block; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: #050813; }
:root { --accent: ${globalAccent}; --font-display: ${FONT_DISPLAY}; }
#root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: #050813; color: #fff; font-family: var(--font-display); }
.clip { position: absolute; }
.bg-base { position: absolute; inset: 0; z-index: 0; background: linear-gradient(155deg, #050814 0%, #0a1230 46%, #080d1d 100%); }
.bg-grid { position: absolute; inset: -120px; z-index: 0; opacity: .5; background-image: linear-gradient(rgba(255,255,255,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.055) 1px, transparent 1px); background-size: 86px 86px; -webkit-mask-image: radial-gradient(circle at 50% 40%, #000 0%, transparent 77%); mask-image: radial-gradient(circle at 50% 40%, #000 0%, transparent 77%); }
.orb { position: absolute; border-radius: 50%; pointer-events: none; z-index: 0; }
.beam { position: absolute; z-index: 0; left: -25%; top: -25%; width: 150%; height: 150%; background: linear-gradient(115deg, transparent 32%, rgba(255,255,255,.07) 48%, rgba(255,255,255,.02) 55%, transparent 68%); pointer-events: none; }
.float-shape { position: absolute; z-index: 1; border-radius: 50%; pointer-events: none; }
.fs-1 { width: 190px; height: 190px; left: 7%; top: 60%; border: 3px solid rgba(34,211,238,.28); }
.fs-2 { width: 280px; height: 280px; right: -80px; top: 16%; border: 3px solid rgba(168,85,247,.24); border-style: dashed; }
.fs-3 { width: 112px; height: 112px; left: 78%; top: 78%; border: 3px solid rgba(251,146,60,.3); }
.orb-a { width: ${short ? 900 : 1000}px; height: ${short ? 900 : 1000}px; left: ${short ? -360 : -300}px; top: ${short ? -280 : -420}px; background: radial-gradient(circle, rgba(34,211,238,.3) 0%, rgba(34,211,238,.08) 38%, transparent 68%); }
.orb-b { width: ${short ? 820 : 900}px; height: ${short ? 820 : 900}px; right: ${short ? -310 : -280}px; top: ${short ? 760 : 280}px; background: radial-gradient(circle, rgba(168,85,247,.28) 0%, rgba(168,85,247,.07) 38%, transparent 68%); }
.orb-c { width: ${short ? 720 : 760}px; height: ${short ? 720 : 760}px; left: ${short ? -250 : 520}px; bottom: ${short ? -260 : -420}px; background: radial-gradient(circle, rgba(251,146,60,.2) 0%, rgba(251,146,60,.04) 40%, transparent 68%); }
.vignette { position: absolute; inset: 0; z-index: 1; background: radial-gradient(circle at 50% 42%, transparent 36%, rgba(2,4,12,.55) 100%); }
.caption-shade { position: absolute; left: 0; right: 0; bottom: 0; height: 38%; z-index: 20; background: linear-gradient(to top, rgba(3,6,16,.94), rgba(3,6,16,0)); pointer-events: none; }
.twinkle { position: absolute; z-index: 1; border-radius: 50%; background: #fff; opacity: .26; }
.progress-track { position: absolute; z-index: 30; left: ${short ? 78 : 90}px; right: ${short ? 78 : 90}px; top: ${short ? 42 : 30}px; height: 8px; border-radius: 999px; background: rgba(255,255,255,.13); overflow: hidden; }
.progress-fill { width: 100%; height: 100%; border-radius: 999px; transform-origin: left center; background: linear-gradient(90deg, var(--accent), #fff); }
.chapter { position: absolute; inset: 0; z-index: 10; }
.sweep { position: absolute; z-index: 6; top: -20%; bottom: -20%; left: -260px; width: 220px; transform: skewX(-14deg); pointer-events: none; background: linear-gradient(90deg, transparent, rgba(255,255,255,.14), transparent); opacity: 0; }
.chapter-tint { position: absolute; inset: 0; pointer-events: none; }
.big-number { position: absolute; z-index: 0; right: ${short ? -26 : 6}px; top: ${short ? 520 : 250}px; font-family: var(--font-display); font-weight: 800; font-size: ${short ? 560 : 450}px; line-height: 1; letter-spacing: -.09em; color: transparent; -webkit-text-stroke: 2px rgba(255,255,255,.09); user-select: none; pointer-events: none; }
.chapter-inner { position: absolute; inset: 0; display: flex; flex-direction: column; padding: ${short ? '190px 68px 0' : '132px 90px 0'}; }
.format-long .chapter-inner { flex-direction: row; align-items: flex-start; gap: 56px; }
.chapter-head { position: relative; z-index: 2; min-width: 0; }
.format-long .chapter-head { flex: 1.12; }
.chapter-body { position: relative; z-index: 2; min-width: 0; }
.format-short .chapter-body { margin-top: ${short ? 42 : 28}px; display: flex; flex-direction: column; gap: ${short ? 30 : 20}px; }
.format-long .chapter-body { flex: .88; display: flex; flex-direction: column; gap: 22px; padding-top: 8px; }
.eyebrow { display: inline-flex; align-items: center; gap: 13px; padding: 10px 21px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); font-size: 28px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: rgba(255,255,255,.86); }
.format-long .eyebrow { padding: 8px 18px; }
.eyebrow-dot { width: 11px; height: 11px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 18px var(--accent); }
.headline { margin-top: ${short ? 26 : 22}px; font-family: var(--font-display); font-weight: 800; font-size: var(--title-size); line-height: 1.01; letter-spacing: -.035em; color: #fff; text-wrap: balance; text-shadow: 0 12px 44px rgba(0,0,0,.32); }
.headline .hw { display: inline-block; }
.headline .hl { color: var(--accent); }
.headline-rule { margin-top: ${short ? 26 : 20}px; width: ${short ? 230 : 200}px; height: ${short ? 11 : 9}px; border-radius: 999px; transform-origin: left center; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,.08)); }
.lede { margin-top: 20px; max-width: ${short ? 900 : 950}px; font-family: var(--font-display); font-weight: 700; font-size: ${short ? 34 : 27}px; line-height: 1.3; color: rgba(255,255,255,.72); }
.hero-card { position: relative; width: 100%; overflow: hidden; border-radius: ${short ? 44 : 36}px; border: 1px solid rgba(255,255,255,.16); background: linear-gradient(145deg, rgba(255,255,255,.13), rgba(255,255,255,.035)); box-shadow: 0 32px 84px rgba(0,0,0,.38); display: flex; align-items: center; justify-content: center; }
.hero-card::before { content: ''; position: absolute; inset: 0; background: radial-gradient(circle at 18% 8%, var(--accent-soft), transparent 62%); pointer-events: none; }
.hero-glow { position: absolute; width: 440px; height: 440px; border-radius: 50%; background: radial-gradient(circle, var(--accent-strong) 0%, transparent 68%); opacity: .45; pointer-events: none; }
.format-short .icon-card { height: 330px; }
.format-short .stat-card { height: 336px; flex-direction: column; gap: 2px; }
.format-long .icon-card { height: 300px; }
.format-long .stat-card { height: 300px; flex-direction: column; gap: 0; }
.medallion-ring { position: absolute; width: ${short ? 320 : 284}px; height: ${short ? 320 : 284}px; border-radius: 50%; border: 3px dashed rgba(255,255,255,.27); }
.medallion { position: relative; width: ${short ? 232 : 208}px; height: ${short ? 232 : 208}px; border-radius: 50%; background: linear-gradient(145deg, var(--accent), #111827 92%); display: flex; align-items: center; justify-content: center; box-shadow: 0 22px 58px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.34); }
.medallion-inner { width: ${short ? 178 : 158}px; height: ${short ? 178 : 158}px; border-radius: 50%; background: rgba(7,11,24,.76); display: flex; align-items: center; justify-content: center; }
.medallion-inner svg { width: ${short ? 106 : 94}px; height: ${short ? 106 : 94}px; color: #fff; }
.spark { position: absolute; z-index: 2; border-radius: 50%; background: #fff; box-shadow: 0 0 16px #fff; opacity: .25; }
.spark-1 { width: 9px; height: 9px; left: 24%; top: 28%; }
.spark-2 { width: 6px; height: 6px; right: 22%; top: 36%; }
.spark-3 { width: 5px; height: 5px; right: 30%; bottom: 24%; }
.stat-icon { position: absolute; right: 30px; top: 26px; width: ${short ? 58 : 48}px; height: ${short ? 58 : 48}px; color: var(--accent); opacity: .85; }
.stat-icon svg { width: 100%; height: 100%; }
.stat-value { position: relative; z-index: 2; font-family: var(--font-display); font-weight: 800; font-size: ${short ? 188 : 164}px; line-height: .92; letter-spacing: -.055em; background: linear-gradient(180deg, #fff 4%, var(--accent) 96%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.stat-label { position: relative; z-index: 2; max-width: 88%; text-align: center; font-family: var(--font-display); font-weight: 700; font-size: ${short ? 34 : 28}px; line-height: 1.22; color: rgba(255,255,255,.82); }
.points { list-style: none; display: flex; flex-direction: column; gap: ${short ? 14 : 13}px; }
.point { display: flex; align-items: center; gap: ${short ? 18 : 14}px; padding: ${short ? '16px 22px' : '14px 19px'}; border-radius: ${short ? 24 : 20}px; border: 1px solid rgba(255,255,255,.13); background: rgba(255,255,255,.06); box-shadow: inset 0 1px 0 rgba(255,255,255,.06); font-family: var(--font-display); font-weight: 700; font-size: ${short ? 37 : 30}px; line-height: 1.2; color: rgba(255,255,255,.94); }
.point-index { flex: 0 0 auto; font-size: 28px; letter-spacing: .06em; color: var(--accent); }
.point-text { min-width: 0; }
.caption { position: absolute; left: ${short ? 56 : 100}px; right: ${short ? 56 : 100}px; bottom: ${short ? 300 : 64}px; z-index: 40; display: flex; justify-content: center; align-items: flex-end; pointer-events: none; }
.caption-box { display: flex; flex-wrap: wrap; justify-content: center; align-content: center; gap: .02em .26em; max-width: ${short ? 960 : 1580}px; padding: ${short ? '20px 30px' : '15px 28px'}; border-radius: ${short ? 30 : 24}px; border: 1px solid rgba(255,255,255,.15); background: rgba(4,8,20,.78); box-shadow: 0 20px 60px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,255,255,.07); font-family: var(--font-display); font-weight: 800; font-size: ${short ? 58 : 46}px; line-height: 1.12; letter-spacing: -.02em; color: #fff; text-align: center; }
.caption-box.compact { font-size: ${short ? 48 : 38}px; }
.word { position: relative; display: inline-block; }
.word .base { color: #fff; }
.word .lit { position: absolute; left: 0; top: 0; color: var(--cap-accent, var(--accent)); opacity: 0; pointer-events: none; text-shadow: 0 0 24px var(--cap-accent, var(--accent)); }
</style>
</head>
<body>
<div id="root" class="format-${format}" data-composition-id="main" data-start="0" data-duration="${durationSec.toFixed(
    3,
  )}" data-width="${width}" data-height="${height}">
  <div class="bg-base"></div>
  <div class="bg-grid" id="bg-grid"></div>
  <div class="beam"></div>
  <div class="orb orb-a"></div>
  <div class="orb orb-b"></div>
  <div class="orb orb-c"></div>
  <div class="float-shape fs-1"></div>
  <div class="float-shape fs-2"></div>
  <div class="float-shape fs-3"></div>
  ${sparkHtml(short)}
  <div class="vignette"></div>
  <div class="caption-shade"></div>
  <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
  ${chaptersMarkup}
  ${captionMarkup}
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${tl.join('\n')}
window.__timelines['main'] = tl;
</script>
</body>
</html>
`;
}
