import type { CaptionCue, JobFormat, TopicScript } from '@video-workflow/core/domain';
import { normalizeCaptionCues } from '@video-workflow/core/domain';
import type { TopicChapter } from './topicGraphics';

export interface TopicThreeHtmlOptions {
  script: TopicScript;
  captions: CaptionCue[];
  chapters: TopicChapter[];
  format: JobFormat;
  width: number;
  height: number;
  durationSec: number;
}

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
    .map((word, index) => `<span class="hw${index === highlight ? ' hl' : ''}">${escapeHtml(word)}</span>`)
    .join(' ');
}

function titleForChapter(chapter: TopicChapter): string {
  const limit = chapter.kind === 'hook' ? 96 : chapter.kind === 'cta' ? 122 : 86;
  return truncate(chapter.title, limit);
}

function titleSizeFor(title: string, short: boolean): number {
  if (short) {
    if (title.length > 84) return 58;
    if (title.length > 60) return 66;
    if (title.length > 40) return 76;
    return 88;
  }
  if (title.length > 112) return 54;
  if (title.length > 84) return 62;
  if (title.length > 55) return 70;
  return 80;
}

function chapterContent(chapter: TopicChapter, script: TopicScript): {
  points: string[];
  stat?: { value: string; label: string };
} {
  if (chapter.kind !== 'scene' || chapter.sceneIndex === undefined) return { points: [] };
  const scene = script.scenes[chapter.sceneIndex];
  if (!scene) return { points: [] };
  const points = (scene.keyPoints ?? [])
    .map((point) => truncate(point.trim(), 62))
    .filter(Boolean)
    .slice(0, 4);
  const stat =
    scene.stat && scene.stat.value.trim() && scene.stat.label.trim()
      ? { value: scene.stat.value.trim(), label: scene.stat.label.trim() }
      : undefined;
  return stat ? { points, stat } : { points };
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
        `<span class="word" id="cw-${index}-${wordIndex}"><span class="base">${escapeHtml(
          word,
        )}</span><span class="lit">${escapeHtml(word)}</span></span>`,
    )
    .join('');
  return `<div class="caption clip" id="cap-${index}" data-start="${cue.startSec.toFixed(
    3,
  )}" data-duration="${(cue.endSec - cue.startSec).toFixed(3)}" style="--cap-accent:${accent}"><div class="caption-box${
    cue.text.length > 54 ? ' compact' : ''
  }" id="cap-box-${index}" data-layout-allow-overlap>${wordHtml}</div></div>`;
}

/**
 * Build the HTML overlay and Three.js scene data for the final 3D topic video.
 * The Three.js canvas is full-screen; the overlay contains only text, progress,
 * points, stats and captions (no 2D hero card).
 */
export function buildTopicThreeHtml(opts: TopicThreeHtmlOptions): string {
  const { script, chapters, format, width, height, durationSec } = opts;
  const short = height > width;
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
  const accents = chapters.map((chapter) => chapter.accent);
  const tl: string[] = [];
  const add = (line: string) => tl.push(line);

  add(`tl.fromTo('#progress-fill', { scaleX: 0 }, { scaleX: 1, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`);

  chapters.forEach((chapter, index) => {
    const start = chapter.startSec;
    const end = chapter.endSec;
    const dur = Math.max(0.1, end - start);
    const title = titleForChapter(chapter);
    const words = title.split(/\s+/).filter(Boolean);
    const { points, stat } = chapterContent(chapter, script);

    if (index === 0) {
      add(`tl.set('#ch-0', { opacity: 1 }, 0);`);
      add(`tl.fromTo('#chi-0', { opacity: 1, y: 14, scale: 0.992 }, { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out' }, 0);`);
    } else {
      add(`tl.fromTo('#chi-${index}', { opacity: 0, y: ${short ? 38 : 28}, scale: 0.975 }, { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out' }, ${start.toFixed(3)});`);
      add(`tl.fromTo('#ey-${index}', { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power3.out' }, ${(start + 0.04).toFixed(3)});`);
    }
    add(`tl.fromTo('#rule-${index}', { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: 'power3.out' }, ${(start + (index === 0 ? 0.2 : 0.36)).toFixed(3)});`);
    words.forEach((_, wordIndex) => {
      add(
        `tl.fromTo('#hl-${index} .hw:nth-child(${wordIndex + 1})', { opacity: ${index === 0 ? 1 : 0}, y: ${
          index === 0 ? 22 : 46
        }, rotation: 2 }, { opacity: 1, y: 0, rotation: 0, duration: ${
          index === 0 ? 0.45 : 0.5
        }, ease: 'back.out(1.5)' }, ${(start + (index === 0 ? 0.02 : 0.12) + wordIndex * 0.035).toFixed(3)});`,
      );
    });
    if (stat) {
      add(`tl.fromTo('#stat-${index}', { opacity: 0, scale: 0.82, y: 18 }, { opacity: 1, scale: 1, y: 0, duration: 0.5, ease: 'back.out(1.6)' }, ${(start + 0.32).toFixed(3)});`);
    }
    if (points.length > 0) {
      const revealStart = start + 0.75;
      const lastReveal = Math.max(revealStart, end - 1.4);
      points.forEach((_, pointIndex) => {
        const at =
          points.length === 1 ? revealStart : revealStart + (pointIndex / (points.length - 1)) * (lastReveal - revealStart);
        add(`tl.set('#pt-${index}-${pointIndex}', { opacity: 0, y: 24, scale: 0.96 }, ${start.toFixed(3)});`);
        add(`tl.to('#pt-${index}-${pointIndex}', { opacity: 1, y: 0, scale: 1, duration: 0.36, ease: 'power3.out' }, ${at.toFixed(3)});`);
      });
    }
    if (dur > 0.75) {
      add(`tl.to('#chi-${index}', { opacity: 0, y: -28, scale: 0.985, duration: 0.16, ease: 'power2.in' }, ${(end - 0.16).toFixed(3)});`);
    }
  });

  cues.forEach((cue, cueIndex) => {
    add(`tl.fromTo('#cap-box-${cueIndex}', { opacity: 0, y: 20, scale: 0.95 }, { opacity: 1, y: 0, scale: 1, duration: 0.15, ease: 'back.out(1.6)' }, ${cue.startSec.toFixed(3)});`);
    wordTimings(cue).forEach((timing, wordIndex) => {
      add(`tl.to('#cw-${cueIndex}-${wordIndex} .lit', { opacity: 1, duration: 0.012, ease: 'none' }, ${timing.startSec.toFixed(3)});`);
      add(`tl.to('#cw-${cueIndex}-${wordIndex} .lit', { opacity: 0, duration: 0.012, ease: 'none' }, ${timing.endSec.toFixed(3)});`);
    });
  });
  add(`tl.to({}, { duration: ${durationSec.toFixed(3)} }, 0);`);

  const chaptersHtml = chapters
    .map((chapter, index) => {
      const title = titleForChapter(chapter);
      const size = titleSizeFor(title, short);
      const { points, stat } = chapterContent(chapter, script);
      const pointsHtml = points.length
        ? `<ul class="points" id="points-${index}">${points
            .map(
              (point, pointIndex) =>
                `<li class="point" id="pt-${index}-${pointIndex}"><span class="point-index">${String(
                  pointIndex + 1,
                ).padStart(2, '0')}</span><span>${escapeHtml(point)}</span></li>`,
            )
            .join('')}</ul>`
        : '';
      const statHtml = stat
        ? `<div class="stat-card" id="stat-${index}"><div class="stat-value">${escapeHtml(
            stat.value,
          )}</div><div class="stat-label">${escapeHtml(stat.label)}</div></div>`
        : '';
      return `<section class="chapter clip${stat ? ' has-stat' : ''}" id="ch-${index}" data-start="${chapter.startSec.toFixed(
        3,
      )}" data-duration="${(chapter.endSec - chapter.startSec).toFixed(3)}" style="--accent:${chapter.accent}">
        <div class="chapter-inner" id="chi-${index}">
          <div class="eyebrow" id="ey-${index}"><span class="eyebrow-dot"></span>${escapeHtml(chapter.label)}</div>
          <h1 class="headline" id="hl-${index}" style="--title-size:${size}px">${headlineHtml(title)}</h1>
          <div class="rule" id="rule-${index}"></div>
          ${statHtml}
          ${pointsHtml}
        </div>
      </section>`;
    })
    .join('\n');
  const captionsHtml = cues.map((cue, index) => renderCaptionCue(cue, index, accentForCue(cue.startSec))).join('\n');
  const data = {
    duration: durationSec,
    width,
    height,
    chapters: chapters.map((chapter) => ({
      start: chapter.startSec,
      end: chapter.endSec,
      kind: chapter.kind,
      theme: chapter.icon,
      accent: chapter.accent,
    })),
  };
  const safeJson = JSON.stringify(data).replace(/</g, '\\u003c');

  const accent = accents[0] ?? '#22d3ee';
  const statTop = short ? '140px' : '108px';
  const statRight = short ? '56px' : '72px';
  const statWidth = short ? '280px' : '360px';
  const statValueSize = short ? '68px' : '78px';
  const statLabelSize = short ? '23px' : '25px';
  const statPadding = short ? '16px 18px' : '20px 24px';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${width}, height=${height}" />
<title>Cutloom topic 3D</title>
<script type="importmap">{"imports":{"three":"./assets/vendor/three.module.min.js","three/addons/":"./assets/addons/"}}</script>
<script src="./assets/vendor/gsap.min.js"></script>
<style>
@font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; }
@font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-ExtraBold.ttf') format('truetype'); font-weight: 800; }
@font-face { font-family: 'Noto Sans Devanagari'; src: url('assets/fonts/NotoSansDevanagari-Bold.ttf') format('truetype'); font-weight: 700; }
:root { --accent: ${accent}; --font-display: 'Poppins', 'Noto Sans Devanagari', sans-serif; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: #040611; }
#root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; color: #fff; font-family: var(--font-display); }
#gl-canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; display: block; }
.scrim-top { position: absolute; top: 0; left: 0; right: 0; z-index: 1; pointer-events: none; height: ${short ? '48%' : '100%'}; background: ${
    short
      ? 'linear-gradient(to bottom, rgba(3,6,16,.82), rgba(3,6,16,.3) 58%, transparent)'
      : 'linear-gradient(to right, rgba(3,6,16,.93) 0%, rgba(3,6,16,.65) 38%, transparent 72%)'
  }; }
.scrim-bottom { position: absolute; left: 0; right: 0; bottom: 0; z-index: 1; pointer-events: none; height: ${short ? '44%' : '30%'}; background: linear-gradient(to top, rgba(3,6,16,.95), rgba(3,6,16,.42) 55%, transparent); }
.vignette { position: absolute; inset: 0; z-index: 1; pointer-events: none; background: radial-gradient(circle at 50% 40%, transparent 45%, rgba(2,4,12,.45) 100%); }
.progress-track { position: absolute; z-index: 30; left: ${short ? 64 : 80}px; right: ${short ? 64 : 80}px; top: 38px; height: 8px; border-radius: 999px; background: rgba(255,255,255,.14); overflow: hidden; }
.progress-fill { width: 100%; height: 100%; border-radius: 999px; transform-origin: left center; background: linear-gradient(90deg, #22d3ee, #fff); }
.chapter { position: absolute; inset: 0; z-index: 10; }
.chapter-inner { position: absolute; inset: 0; padding: ${short ? '140px 64px 0' : '100px 80px 0'}; }
.eyebrow { display: inline-flex; align-items: center; gap: 13px; padding: 8px 18px; border-radius: 999px; border: 1px solid rgba(255,255,255,.16); background: rgba(4,8,20,.45); font-size: 28px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: rgba(255,255,255,.88); }
.eyebrow-dot { width: 11px; height: 11px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 18px var(--accent); }
.headline { margin-top: ${short ? 24 : 20}px; width: ${short ? '960px' : '1020px'}; font-family: var(--font-display); font-weight: 800; font-size: var(--title-size); line-height: 1.02; letter-spacing: -.035em; text-wrap: balance; text-shadow: 0 12px 36px rgba(0,0,0,.5); }
.chapter.has-stat .headline { width: ${short ? '620px' : '1020px'}; }
.headline .hw { display: inline-block; }
.headline .hl { color: var(--accent); }
.rule { margin-top: ${short ? 20 : 18}px; width: 230px; height: 10px; border-radius: 999px; transform-origin: left center; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,.08)); }
.stat-card { position: absolute; z-index: 4; top: ${statTop}; right: ${statRight}; width: ${statWidth}; padding: ${statPadding}; border-radius: 26px; border: 1px solid rgba(255,255,255,.16); background: rgba(4,8,20,.7); box-shadow: 0 18px 48px rgba(0,0,0,.32); text-align: center; }
.stat-value { font-family: var(--font-display); font-weight: 800; font-size: ${statValueSize}; line-height: 1; letter-spacing: -.05em; background: linear-gradient(180deg, #fff 8%, var(--accent) 96%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.stat-label { margin-top: 8px; font-family: var(--font-display); font-weight: 700; font-size: ${statLabelSize}; line-height: 1.2; color: rgba(255,255,255,.82); }
.points { position: absolute; z-index: 3; left: ${short ? 64 : 80}px; right: ${short ? 64 : 'auto'}; bottom: ${short ? 442 : 210}px; width: ${short ? 'auto' : '820px'}; list-style: none; display: flex; flex-direction: column; gap: ${short ? 12 : 11}px; }
.point { display: flex; align-items: center; gap: ${short ? 16 : 14}px; padding: ${short ? '15px 20px' : '13px 18px'}; border-radius: ${short ? 22 : 20}px; border: 1px solid rgba(255,255,255,.16); background: rgba(4,8,20,.7); box-shadow: 0 14px 40px rgba(0,0,0,.3); font-size: ${short ? 35 : 30}px; font-weight: 700; line-height: 1.2; color: rgba(255,255,255,.96); }
.point-index { flex: 0 0 auto; font-size: 28px; letter-spacing: .06em; color: var(--accent); }
.caption { position: absolute; left: ${short ? 56 : 100}px; right: ${short ? 56 : 100}px; bottom: ${short ? 220 : 42}px; z-index: 40; display: flex; justify-content: center; align-items: flex-end; pointer-events: none; }
.caption-box { display: flex; flex-wrap: wrap; justify-content: center; gap: .02em .26em; max-width: ${short ? 960 : 1580}px; padding: ${short ? '20px 30px' : '14px 26px'}; border-radius: ${short ? 30 : 24}px; border: 1px solid rgba(255,255,255,.15); background: rgba(4,8,20,.8); box-shadow: 0 20px 60px rgba(0,0,0,.45); font-family: var(--font-display); font-weight: 800; font-size: ${short ? 58 : 44}px; line-height: 1.12; letter-spacing: -.02em; color: #fff; text-align: center; }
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
  <canvas id="gl-canvas" class="clip" data-start="0" data-duration="${durationSec.toFixed(
    3,
  )}" data-track-index="0"></canvas>
  <div class="scrim-top"></div>
  <div class="scrim-bottom"></div>
  <div class="vignette"></div>
  <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
  ${chaptersHtml}
  ${captionsHtml}
</div>
<script>window.__TOPIC_3D_DATA__ = ${safeJson};</script>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${tl.join('\n')}
window.__timelines['main'] = tl;
</script>
<script type="module" src="./assets/render.js"></script>
</body>
</html>
`;
}
