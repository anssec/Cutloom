import type { CaptionCue, JobFormat, TopicScript } from '@video-workflow/core/domain';
import { normalizeCaptionCues } from '@video-workflow/core/domain';
import type { TopicChapter } from './topicGraphics';

export interface TopicStockOptions {
  script: TopicScript;
  captions: CaptionCue[];
  chapters: TopicChapter[];
  /** One relative asset path (assets/img/...) or null per chapter, in chapter order. */
  images: Array<string | null>;
  format: JobFormat;
  width: number;
  height: number;
  durationSec: number;
  topic?: string;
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
    if (title.length > 84) return 58;
    if (title.length > 60) return 66;
    if (title.length > 40) return 76;
    return 88;
  }
  if (title.length > 112) return 54;
  if (title.length > 84) return 62;
  if (title.length > 55) return 72;
  return 86;
}

function chapterContent(
  chapter: TopicChapter,
  script: TopicScript,
): { points: string[]; stat?: { value: string; label: string } } {
  if (chapter.kind !== 'scene' || chapter.sceneIndex === undefined) return { points: [] };
  const scene = script.scenes[chapter.sceneIndex];
  if (!scene) return { points: [] };
  const points = (scene.keyPoints ?? [])
    .map((point) => truncate(point.trim(), 62))
    .filter(Boolean)
    .slice(0, scene.stat ? 3 : 4);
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

/**
 * Build the stock-photo topic composition: full-bleed real photos (one per chapter, with a
 * branded gradient fallback when a photo is missing), a dark scrim for text contrast, kinetic
 * headline, English key-point chips, optional stat card, progress bar, chapter counter and
 * word-highlighted captions. Everything is deterministic and uses only local assets.
 */
export function buildTopicStockHtml(opts: TopicStockOptions): string {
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
  const accent = accents[0] ?? '#22d3ee';
  const tl: string[] = [];
  const add = (line: string) => tl.push(line);

  add(
    `tl.fromTo('#progress-fill', { scaleX: 0 }, { scaleX: 1, duration: ${durationSec.toFixed(3)}, ease: 'none' }, 0);`,
  );

  chapters.forEach((chapter, index) => {
    const start = chapter.startSec;
    const end = chapter.endSec;
    const dur = Math.max(0.1, end - start);
    const title = titleForChapter(chapter);
    const words = title.split(/\s+/).filter(Boolean);
    const { points, stat } = chapterContent(chapter, script);
    const image = opts.images[index];

    if (image) {
      add(
        `tl.fromTo('#img-${index}', { scale: 1.02 }, { scale: 1.12, duration: ${dur.toFixed(
          3,
        )}, ease: 'none' }, ${start.toFixed(3)});`,
      );
    }

    add(
      `tl.fromTo('#b-${index} .beat-inner', { opacity: 0 }, { opacity: 1, duration: 0.18, ease: 'power1.out' }, ${start.toFixed(
        3,
      )});`,
    );
    add(
      `tl.fromTo('#ey-${index}', { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.42, ease: 'power3.out' }, ${(
        start + 0.06
      ).toFixed(3)});`,
    );
    words.forEach((_, wordIndex) => {
      add(
        `tl.fromTo('#hl-${index} .hl:nth-child(${wordIndex + 1})', { opacity: 0, y: 54, rotation: 2 }, { opacity: 1, y: 0, rotation: 0, duration: 0.5, ease: 'back.out(1.45)' }, ${(
          start + 0.1 + wordIndex * 0.055
        ).toFixed(3)});`,
      );
    });
    if (stat) {
      add(
        `tl.fromTo('#stat-${index}', { opacity: 0, scale: 0.86 }, { opacity: 1, scale: 1, duration: 0.46, ease: 'back.out(1.5)' }, ${(
          start + 0.4
        ).toFixed(3)});`,
      );
    }
    points.forEach((_, pointIndex) => {
      add(
        `tl.fromTo('#chip-${index}-${pointIndex}', { opacity: 0, y: 26, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.38, ease: 'power3.out' }, ${(
          start + 0.34 + pointIndex * 0.09
        ).toFixed(3)});`,
      );
    });
    if (dur > 0.6) {
      add(
        `tl.to('#b-${index} .beat-inner', { opacity: 0, y: -18, duration: 0.16, ease: 'power2.in' }, ${(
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
  const beatBottom = short ? 880 : 200;
  const captionBottom = short ? 672 : 88;
  const progressBottom = short ? 84 : 28;
  const captionFont = short ? 42 : 40;
  const captionMaxWidth = short ? 920 : 1500;
  const chipFont = short ? 30 : 28;
  const chipNumFont = short ? 28 : 26;
  const statValueSize = short ? 86 : 78;
  const statLabelSize = short ? 28 : 26;
  const eyebrowFont = short ? 28 : 26;
  const photoPosition = short ? '50% 42%' : '50% 50%';
  const label = truncate(opts.topic?.trim() || script.title, 36);

  const imagesHtml = chapters
    .map((chapter, index) => {
      const start = chapter.startSec;
      const dur = Math.max(0.1, chapter.endSec - start);
      const src = opts.images[index];
      if (src) {
        return `<img class="clip photo" id="img-${index}" data-start="${start.toFixed(
          3,
        )}" data-duration="${dur.toFixed(3)}" data-track-index="1" src="${escapeHtml(
          src,
        )}" alt="" style="object-position:${photoPosition}" />`;
      }
      return `<div class="clip photo fallback" id="img-${index}" data-start="${start.toFixed(
        3,
      )}" data-duration="${dur.toFixed(3)}" data-track-index="1" style="--accent:${chapter.accent}"></div>`;
    })
    .join('\n      ');

  const scrimsHtml = chapters
    .map((chapter, index) => {
      const start = chapter.startSec;
      const dur = Math.max(0.1, chapter.endSec - start);
      return `<div class="clip scrim" id="scrim-${index}" data-start="${start.toFixed(
        3,
      )}" data-duration="${dur.toFixed(3)}" data-track-index="2" data-layout-ignore></div>`;
    })
    .join('\n      ');

  const beatsHtml = chapters
    .map((chapter, index) => {
      const start = chapter.startSec;
      const dur = Math.max(0.1, chapter.endSec - start);
      const title = titleForChapter(chapter);
      const size = titleSizeFor(title, short);
      const { points, stat } = chapterContent(chapter, script);
      const statHtml = stat
        ? `<div class="stat" id="stat-${index}"><span class="stat-value">${escapeHtml(
            stat.value,
          )}</span><span class="stat-label">${escapeHtml(stat.label)}</span></div>`
        : '';
      const pointsHtml = points.length
        ? `<ul class="chips">${points
            .map(
              (point, pointIndex) =>
                `<li class="chip" id="chip-${index}-${pointIndex}"><span class="chip-num">${String(
                  pointIndex + 1,
                ).padStart(2, '0')}</span><span>${escapeHtml(point)}</span></li>`,
            )
            .join('')}</ul>`
        : '';
      return `<section class="beat clip" id="b-${index}" data-start="${start.toFixed(
        3,
      )}" data-duration="${dur.toFixed(3)}" data-track-index="4" data-layout-allow-overlap style="--accent:${
        chapter.accent
      }">
        <div class="beat-inner" id="bi-${index}">
          <div class="eyebrow" id="ey-${index}"><span class="eyebrow-dot"></span>${escapeHtml(
            chapter.label,
          )}</div>
          <h1 class="headline" id="hl-${index}" style="--title-size:${size}px">${headlineHtml(title)}</h1>
          ${statHtml}
          ${pointsHtml}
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

  const style = `
      @font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; }
      @font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-ExtraBold.ttf') format('truetype'); font-weight: 800; }
      @font-face { font-family: 'Noto Sans Devanagari'; src: url('assets/fonts/NotoSansDevanagari-Bold.ttf') format('truetype'); font-weight: 700; }
      :root { --ground: #05070d; --ink: #f8fafc; --muted: rgba(226, 232, 240, 0.72); --line: rgba(255, 255, 255, 0.14); --accent: ${accent}; --font: ${FONT_DISPLAY}; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: var(--ground); }
      body { font-family: var(--font); color: var(--ink); -webkit-font-smoothing: antialiased; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: var(--ground); }
      .backdrop { position: absolute; inset: 0; z-index: 0; background: radial-gradient(120% 80% at 50% 0%, #0d1a2b 0%, #070b14 46%, #04060b 100%); }
      .grid { position: absolute; inset: 0; z-index: 0; opacity: 0.14; background-image: linear-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 163, 184, 0.12) 1px, transparent 1px); background-size: ${short ? 120 : 150}px ${short ? 120 : 150}px; }
      .photo { position: absolute; inset: 0; width: ${width}px; height: ${height}px; object-fit: cover; z-index: 1; }
      .photo.fallback { background: radial-gradient(90% 70% at 70% 20%, color-mix(in srgb, var(--accent) 34%, transparent) 0%, transparent 60%), linear-gradient(145deg, #0c1a2c 0%, #070b14 60%, #04060b 100%); }
      .scrim { position: absolute; inset: 0; z-index: 2; background: ${
        short
          ? 'linear-gradient(180deg, rgba(5, 7, 13, 0.42) 0%, rgba(5, 7, 13, 0.34) 18%, rgba(5, 7, 13, 0.78) 34%, rgba(5, 7, 13, 0.94) 52%, #05070d 70%, #05070d 100%), linear-gradient(90deg, rgba(5, 7, 13, 0.72) 0%, rgba(5, 7, 13, 0.2) 45%, rgba(5, 7, 13, 0.62) 100%)'
          : 'linear-gradient(90deg, rgba(5, 7, 13, 0.94) 0%, rgba(5, 7, 13, 0.78) 38%, rgba(5, 7, 13, 0.32) 70%, rgba(5, 7, 13, 0.5) 100%), linear-gradient(180deg, rgba(5, 7, 13, 0.55) 0%, transparent 26%, transparent 62%, rgba(5, 7, 13, 0.9) 100%)'
      }; }
      .series { position: absolute; top: ${topBarTop}px; left: ${left}px; z-index: 10; display: flex; align-items: center; gap: 14px; padding: 6px 18px 6px 14px; border-radius: 999px; background: rgba(5, 7, 13, 0.72); font-weight: 700; font-size: ${eyebrowFont}px; letter-spacing: 0.2em; text-transform: uppercase; color: rgba(248, 250, 252, 0.92); }
      .series-dot { width: 12px; height: 12px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 18px var(--accent); }
      .counter { position: absolute; top: ${topBarTop - 6}px; right: ${left}px; z-index: 10; padding: 6px 16px; border-radius: 999px; background: rgba(5, 7, 13, 0.72); font-weight: 700; font-size: ${eyebrowFont}px; letter-spacing: 0.14em; color: rgba(248, 250, 252, 0.95); }
      .beat { position: absolute; inset: 0; z-index: 6; display: flex; align-items: flex-end; padding: 0 ${left}px ${beatBottom}px; }
      .beat-inner { width: 100%; max-width: ${short ? '100%' : '1180px'}; }
      .eyebrow { display: inline-flex; align-items: center; gap: 14px; margin-bottom: 24px; padding: 7px 16px 7px 12px; border-radius: 999px; background: rgba(5, 7, 13, 0.6); font-weight: 700; font-size: ${eyebrowFont}px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--accent); }
      .eyebrow-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
      .headline { font-weight: 800; font-size: var(--title-size); line-height: 0.98; letter-spacing: -0.035em; color: #f8fafc; text-shadow: 0 6px 18px rgba(0, 0, 0, 0.85), 0 18px 60px rgba(0, 0, 0, 0.7); }
      .hl { display: inline-block; }
      .hl.accent { color: var(--accent); }
      .chips { list-style: none; display: flex; flex-direction: column; gap: ${short ? 14 : 12}px; margin-top: ${short ? 34 : 28}px; align-items: flex-start; }
      .chip { display: inline-flex; align-items: center; gap: 16px; padding: ${short ? '12px 24px 12px 14px' : '10px 22px 10px 12px'}; border-radius: 999px; border: 1px solid var(--line); background: rgba(9, 14, 26, 0.78); font-weight: 700; font-size: ${chipFont}px; color: rgba(248, 250, 252, 0.96); }
      .chip-num { display: inline-flex; align-items: center; justify-content: center; min-width: ${short ? 58 : 52}px; height: ${short ? 44 : 40}px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--accent); font-size: ${chipNumFont}px; letter-spacing: 0.04em; }
      .stat { display: inline-flex; align-items: baseline; gap: 18px; margin-top: ${short ? 26 : 22}px; padding: ${short ? '18px 28px' : '14px 24px'}; border-radius: 22px; border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); background: rgba(9, 14, 26, 0.8); }
      .stat-value { font-weight: 800; font-size: ${statValueSize}px; color: var(--accent); line-height: 0.9; }
      .stat-label { font-weight: 700; font-size: ${statLabelSize}px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
      .cap { position: absolute; left: 0; right: 0; bottom: ${captionBottom}px; z-index: 9; display: flex; justify-content: center; padding: 0 ${short ? 84 : 120}px; }
      .cap-box { max-width: ${captionMaxWidth}px; text-align: center; padding: ${short ? '14px 24px 16px' : '12px 22px 14px'}; border-radius: 18px; background: rgba(3, 7, 18, 0.8); border: 1px solid rgba(255, 255, 255, 0.08); font-weight: 700; font-size: ${captionFont}px; line-height: 1.24; letter-spacing: -0.005em; color: #f8fafc; }
      .cap-box.compact { font-size: ${short ? 38 : 36}px; }
      .w { position: relative; display: inline-block; white-space: pre; }
      .w + .w { margin-left: 0.24em; }
      .lit { position: absolute; left: 0; top: 0; color: var(--cap-accent, var(--accent)); opacity: 0; }
      .progress { position: absolute; left: 0; right: 0; bottom: ${progressBottom}px; z-index: 10; height: 6px; background: rgba(255, 255, 255, 0.12); }
      .progress-fill { width: 100%; height: 100%; background: linear-gradient(90deg, #22d3ee, #f59e0b, #a78bfa, #34d399); transform-origin: 0 50%; }
      .grain { position: absolute; inset: 0; z-index: 12; opacity: 0.05; pointer-events: none; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='160' height='160' filter='url(%23n)' opacity='0.55'/></svg>"); }
  `;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${width}, height=${height}" />
<title>Cutloom topic stock</title>
<script src="assets/vendor/gsap.min.js"></script>
<style>${style}</style>
</head>
<body>
<div id="root" class="format-${format}" data-composition-id="main" data-start="0" data-duration="${durationSec.toFixed(
    3,
  )}" data-width="${width}" data-height="${height}">
      <div class="backdrop"></div>
      <div class="grid" data-layout-ignore></div>
      ${imagesHtml}
      ${scrimsHtml}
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
