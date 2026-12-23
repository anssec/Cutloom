import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JobFormat, TopicScript, Transcript } from '@video-workflow/core/domain';
import type { CaptionCue } from './captions';
import { buildAss, buildCaptionCues, captionWords, escapeAssText, formatAssTime } from './captions';
import { escapeFilterPath } from './render';
import { buildTopicChapters, buildTopicMotionAss } from './topicGraphics';
import { buildTopicHyperframeHtml } from './topicHyperframe';
import { buildTopicThreeHtml } from './topicThree';
import { buildTopicStockHtml } from './topicStock';
import { buildTopicAnimatedHtml, type AnimatedStyleId } from './topicAnimated';
import { resolveStockImages } from './stockImages';
import { runCommand } from '../tools/exec';
import { probeMedia } from '../tools/ffprobe';

export { buildTopicChapters, buildTopicMotionAss } from './topicGraphics';

export interface TopicRenderRequest {
  script: TopicScript;
  voiceoverPath: string;
  transcript: Transcript;
  /** Final display captions (already transliterated and possibly owner-edited). */
  captions?: CaptionCue[];
  /** Short topic label shown in the motion-graphics header. */
  topic?: string;
  /** Per-job visual style: stock photos (default) or the code-drawn animated explainer. */
  renderer?: 'stock' | 'animated';
  /** Animated style variant (auto picks from the topic's content type). */
  animatedStyle?: AnimatedStyleId;
  format: JobFormat;
  outputPath: string;
  workDir: string;
  /** Worker data directory; used to find the persistent stock-image cache. */
  dataDir?: string;
  signal?: AbortSignal;
}

export interface TopicRenderResult {
  outputPath: string;
  durationSec: number;
  captionsPath: string;
  /** Stock-photo attributions when the stock renderer was used. */
  stockCredits?: string[];
}

const requireFromWorker = createRequire(import.meta.url);
const WORKER_FONTS_DIR = fileURLToPath(new URL('../../assets/fonts', import.meta.url));
const WORKER_THREE_DIR = fileURLToPath(new URL('../../assets/three', import.meta.url));

export interface TopicRenderDeps {
  runCommandImpl?: typeof runCommand;
  probeMediaImpl?: typeof probeMedia;
  resolveStockImagesImpl?: typeof resolveStockImages;
}

const DIMENSIONS = {
  short: { width: 1080, height: 1920 },
  long: { width: 1920, height: 1080 },
} as const;

interface TitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export function buildSceneTitleCues(script: TopicScript, durationSec: number): TitleCue[] {
  const entries = script.scenes
    .map((scene) => ({ text: (scene.onScreenText || '').trim(), chars: Math.max(1, (scene.narration || '').trim().length) }))
    .filter((entry) => entry.text.length > 0);
  if (entries.length === 0 || durationSec <= 0) return [];
  const totalChars = entries.reduce((sum, entry) => sum + entry.chars, 0);
  const cues: TitleCue[] = [];
  let cursor = 0;
  for (const entry of entries) {
    const duration = (entry.chars / totalChars) * durationSec;
    const end = Math.min(durationSec, cursor + duration);
    if (end - cursor >= 0.3) cues.push({ startSec: cursor, endSec: end, text: entry.text });
    cursor = end;
  }
  return cues;
}

export function buildTopicAss(
  script: TopicScript,
  captions: CaptionCue[],
  titles: TitleCue[],
  opts: { width: number; height: number },
): string {
  const { width, height } = opts;
  const short = height > width;
  const titleSize = short ? 66 : 60;
  const captionSize = short ? 62 : 48;
  const captionMargin = short ? 230 : 90;
  const titleMargin = short ? 170 : 90;
  const base = buildAss(captions, {
    playResX: width,
    playResY: height,
    fontSize: captionSize,
    marginV: captionMargin,
  });
  const lines = base.split('\n');
  const styleIndex = lines.findIndex((line) => line.startsWith('Style: Default,'));
  if (styleIndex < 0) return base;
  lines[styleIndex] = lines[styleIndex].replace('Style: Default,', 'Style: Caption,');
  const titleStyle = `Style: Title,Noto Sans,${titleSize},&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,0,8,60,60,${titleMargin},1`;
  lines.splice(styleIndex + 1, 0, titleStyle);
  const eventStart = lines.findIndex((line) => line.startsWith('Format: Layer, Start, End'));
  const insertAt = eventStart >= 0 ? eventStart + 1 : lines.length;
  const titleEvents = titles.map(
    (cue) =>
      `Dialogue: 1,${formatAssTime(cue.startSec)},${formatAssTime(cue.endSec)},Title,,0,0,0,,${escapeAssText(cue.text)}`,
  );
  lines.splice(insertAt, 0, ...titleEvents);
  // Retarget existing caption dialogues to the Caption style.
  const withCaptions = lines.map((line) =>
    line.startsWith('Dialogue: 0,') && line.includes(',Default,,')
      ? line.replace(',Default,,', ',Caption,,')
      : line,
  );
  return `${withCaptions.join('\n')}\n`;
}

/** Legacy ffmpeg/ASS renderer, kept as a guaranteed fallback. */
export async function renderTopicVideoAss(
  req: TopicRenderRequest,
  deps: TopicRenderDeps = {},
): Promise<{ outputPath: string; durationSec: number; captionsPath: string }> {
  const run = deps.runCommandImpl ?? runCommand;
  const probe = deps.probeMediaImpl ?? probeMedia;
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  const { width, height } = DIMENSIONS[req.format];
  mkdirSync(req.workDir, { recursive: true });
  mkdirSync(path.dirname(req.outputPath), { recursive: true });

  const voiceInfo = await probe(req.voiceoverPath);
  const durationSec = voiceInfo.durationSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('voiceover duration is missing');

  const words = captionWords(req.transcript.words, req.transcript.language);
  const captions = req.captions && req.captions.length > 0 ? req.captions : buildCaptionCues(words);
  const chapters = buildTopicChapters(req.script, durationSec);
  const captionsPath = path.join(req.workDir, 'caption-layout.ass');
  writeFileSync(
    captionsPath,
    buildTopicMotionAss(chapters, captions, { width, height, durationSec }),
  );

  const background =
    `gradients=s=${width}x${height}:r=30:c0=0x0b1020:c1=0x1e3a8a:c2=0x6d28d9:c3=0xdb2777:c4=0x0891b2:c5=0x0b1020:n=6` +
    `:x0=0:y0=0:x1=${width}:y1=${height}:d=${durationSec}:type=spiral:speed=0.015`;
  await run(
    ffmpeg,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      background,
      '-i',
      req.voiceoverPath,
      '-filter_complex',
      `[0:v]ass=${escapeFilterPath(captionsPath)}[v]`,
      '-map',
      '[v]',
      '-map',
      '1:a',
      '-af',
      'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '30',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(durationSec),
      '-movflags',
      '+faststart',
      req.outputPath,
    ],
    { signal: req.signal },
  );
  if (!existsSync(req.outputPath)) throw new Error('ffmpeg did not produce the rendered topic video');
  const info = await probe(req.outputPath);
  return { outputPath: req.outputPath, durationSec: info.durationSec || durationSec, captionsPath };
}

function resolveHyperframesBin(): string {
  const configured = process.env.HYPERFRAMES_BIN;
  if (configured) return configured;
  const packageJson = requireFromWorker.resolve('hyperframes/package.json');
  return path.join(path.dirname(packageJson), 'bin', 'hyperframes.mjs');
}

function resolveBrowserPath(): string | undefined {
  const configured = process.env.HYPERFRAMES_BROWSER_PATH;
  if (configured) return configured;
  const candidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

function resolveGsapPath(): string {
  return requireFromWorker.resolve('gsap/dist/gsap.min.js');
}

async function renderTopicVideoHyperframe(
  req: TopicRenderRequest,
  deps: TopicRenderDeps = {},
): Promise<{ outputPath: string; durationSec: number; captionsPath: string }> {
  const run = deps.runCommandImpl ?? runCommand;
  const probe = deps.probeMediaImpl ?? probeMedia;
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  const { width, height } = DIMENSIONS[req.format];
  mkdirSync(req.workDir, { recursive: true });
  mkdirSync(path.dirname(req.outputPath), { recursive: true });

  const voiceInfo = await probe(req.voiceoverPath);
  const durationSec = voiceInfo.durationSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('voiceover duration is missing');

  const words = captionWords(req.transcript.words, req.transcript.language);
  const captions = req.captions && req.captions.length > 0 ? req.captions : buildCaptionCues(words);
  const captionsPath = path.join(req.workDir, 'captions.ass');
  writeFileSync(
    captionsPath,
    buildAss(captions, {
      playResX: width,
      playResY: height,
      fontSize: req.format === 'short' ? 64 : 48,
      marginV: req.format === 'short' ? 240 : 90,
    }),
  );

  const projectDir = path.join(req.workDir, 'hyperframe');
  rmSync(projectDir, { recursive: true, force: true });
  mkdirSync(path.join(projectDir, 'fonts'), { recursive: true });
  mkdirSync(path.join(projectDir, 'vendor'), { recursive: true });
  writeFileSync(
    path.join(projectDir, 'index.html'),
    buildTopicHyperframeHtml({
      script: req.script,
      captions,
      format: req.format,
      width,
      height,
      durationSec,
      ...(req.topic ? { topic: req.topic } : {}),
    }),
  );
  copyFileSync(path.join(WORKER_FONTS_DIR, 'Poppins-Bold.ttf'), path.join(projectDir, 'fonts', 'Poppins-Bold.ttf'));
  copyFileSync(
    path.join(WORKER_FONTS_DIR, 'Poppins-ExtraBold.ttf'),
    path.join(projectDir, 'fonts', 'Poppins-ExtraBold.ttf'),
  );
  copyFileSync(
    path.join(WORKER_FONTS_DIR, 'NotoSansDevanagari-Bold.ttf'),
    path.join(projectDir, 'fonts', 'NotoSansDevanagari-Bold.ttf'),
  );
  copyFileSync(resolveGsapPath(), path.join(projectDir, 'vendor', 'gsap.min.js'));
  // Chromium's SingletonSocket has a ~108 byte path limit. A temp folder under /data/jobs
  // is far too long, which aborts Chromium before rendering starts.
  const hfTmpDir = mkdtempSync(path.join(tmpdir(), 'vw-hf-'));

  const graphicsPath = path.join(req.workDir, 'hyperframe-render.mp4');
  rmSync(graphicsPath, { force: true });
  const browserPath = resolveBrowserPath();
  const hyperframesBin = resolveHyperframesBin();
  const workers = process.env.HYPERFRAMES_WORKERS ?? '2';
  const renderArgs = [
    hyperframesBin,
    'render',
    projectDir,
    '-o',
    graphicsPath,
    '--fps',
    '30',
    '--format',
    'mp4',
    '--workers',
    workers,
    '--quiet',
  ];
  const quality = process.env.HYPERFRAMES_QUALITY;
  if (quality) renderArgs.push('--quality', quality);
  try {
    await run(process.execPath, renderArgs, {
      signal: req.signal,
      timeoutMs: Number(process.env.HYPERFRAMES_TIMEOUT_MS ?? 45 * 60 * 1000),
      maxBuffer: 20 * 1024 * 1024,
      env: {
        ...process.env,
        ...(browserPath ? { HYPERFRAMES_BROWSER_PATH: browserPath } : {}),
        TMPDIR: hfTmpDir,
      },
    });
  } finally {
    rmSync(hfTmpDir, { recursive: true, force: true });
  }
  if (!existsSync(graphicsPath)) throw new Error('HyperFrames did not produce the motion-graphics video');
  const graphicsInfo = await probe(graphicsPath);
  if (!graphicsInfo.hasVideo) throw new Error('HyperFrames rendered no video stream');

  await run(
    ffmpeg,
    [
      '-y',
      '-i',
      graphicsPath,
      '-i',
      req.voiceoverPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-af',
      'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(durationSec),
      '-movflags',
      '+faststart',
      req.outputPath,
    ],
    { signal: req.signal, timeoutMs: 10 * 60 * 1000 },
  );
  if (!existsSync(req.outputPath)) throw new Error('ffmpeg did not produce the rendered topic video');
  const info = await probe(req.outputPath);
  return { outputPath: req.outputPath, durationSec: info.durationSec || durationSec, captionsPath };
}

function resolveThreeAssets(): { modulePath: string; corePath: string; addonPath: string } {
  const modulePath = path.join(path.dirname(requireFromWorker.resolve('three')), 'three.module.min.js');
  const corePath = path.join(path.dirname(requireFromWorker.resolve('three')), 'three.core.min.js');
  const addonPath = requireFromWorker.resolve('three/addons/geometries/RoundedBoxGeometry.js');
  return { modulePath, corePath, addonPath };
}

async function renderTopicVideoThree(
  req: TopicRenderRequest,
  deps: TopicRenderDeps = {},
): Promise<{ outputPath: string; durationSec: number; captionsPath: string }> {
  const run = deps.runCommandImpl ?? runCommand;
  const probe = deps.probeMediaImpl ?? probeMedia;
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  const { width, height } = DIMENSIONS[req.format];
  mkdirSync(req.workDir, { recursive: true });
  mkdirSync(path.dirname(req.outputPath), { recursive: true });

  const voiceInfo = await probe(req.voiceoverPath);
  const durationSec = voiceInfo.durationSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('voiceover duration is missing');

  const words = captionWords(req.transcript.words, req.transcript.language);
  const captions = req.captions && req.captions.length > 0 ? req.captions : buildCaptionCues(words);
  const chapters = buildTopicChapters(req.script, durationSec);
  const captionsPath = path.join(req.workDir, 'captions-3d.ass');
  writeFileSync(
    captionsPath,
    buildAss(captions, {
      playResX: width,
      playResY: height,
      fontSize: req.format === 'short' ? 64 : 48,
      marginV: req.format === 'short' ? 240 : 90,
    }),
  );

  const projectDir = path.join(req.workDir, 'three');
  rmSync(projectDir, { recursive: true, force: true });
  mkdirSync(path.join(projectDir, 'assets', 'fonts'), { recursive: true });
  mkdirSync(path.join(projectDir, 'assets', 'vendor'), { recursive: true });
  mkdirSync(path.join(projectDir, 'assets', 'addons', 'geometries'), { recursive: true });
  writeFileSync(
    path.join(projectDir, 'index.html'),
    buildTopicThreeHtml({
      script: req.script,
      captions,
      chapters,
      format: req.format,
      width,
      height,
      durationSec,
    }),
  );
  copyFileSync(path.join(WORKER_THREE_DIR, 'topicScene.js'), path.join(projectDir, 'assets', 'scene.js'));
  copyFileSync(path.join(WORKER_THREE_DIR, 'topicRender.js'), path.join(projectDir, 'assets', 'render.js'));
  const three = resolveThreeAssets();
  copyFileSync(three.modulePath, path.join(projectDir, 'assets', 'vendor', 'three.module.min.js'));
  copyFileSync(three.corePath, path.join(projectDir, 'assets', 'vendor', 'three.core.min.js'));
  copyFileSync(three.addonPath, path.join(projectDir, 'assets', 'addons', 'geometries', 'RoundedBoxGeometry.js'));
  copyFileSync(resolveGsapPath(), path.join(projectDir, 'assets', 'vendor', 'gsap.min.js'));
  for (const font of ['Poppins-Bold.ttf', 'Poppins-ExtraBold.ttf', 'NotoSansDevanagari-Bold.ttf']) {
    copyFileSync(path.join(WORKER_FONTS_DIR, font), path.join(projectDir, 'assets', 'fonts', font));
  }

  const hfTmpDir = mkdtempSync(path.join(tmpdir(), 'vw-hf3-'));
  const graphicsPath = path.join(req.workDir, 'three-render.mp4');
  rmSync(graphicsPath, { force: true });
  const browserPath = resolveBrowserPath();
  const hyperframesBin = resolveHyperframesBin();
  const renderArgs = [
    hyperframesBin,
    'render',
    projectDir,
    '-o',
    graphicsPath,
    '--fps',
    '30',
    '--format',
    'mp4',
    '--workers',
    process.env.HYPERFRAMES_3D_WORKERS ?? process.env.HYPERFRAMES_WORKERS ?? '2',
    '--quiet',
  ];
  const quality = process.env.HYPERFRAMES_QUALITY;
  if (quality) renderArgs.push('--quality', quality);
  try {
    await run(process.execPath, renderArgs, {
      signal: req.signal,
      timeoutMs: Number(
        process.env.HYPERFRAMES_3D_TIMEOUT_MS ?? process.env.HYPERFRAMES_TIMEOUT_MS ?? 120 * 60 * 1000,
      ),
      maxBuffer: 20 * 1024 * 1024,
      env: {
        ...process.env,
        ...(browserPath ? { HYPERFRAMES_BROWSER_PATH: browserPath } : {}),
        TMPDIR: hfTmpDir,
      },
    });
  } finally {
    rmSync(hfTmpDir, { recursive: true, force: true });
  }
  if (!existsSync(graphicsPath)) throw new Error('HyperFrames did not produce the 3D topic video');
  const graphicsInfo = await probe(graphicsPath);
  if (!graphicsInfo.hasVideo) throw new Error('HyperFrames rendered no video stream');

  await run(
    ffmpeg,
    [
      '-y',
      '-i',
      graphicsPath,
      '-i',
      req.voiceoverPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-af',
      'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(durationSec),
      '-movflags',
      '+faststart',
      req.outputPath,
    ],
    { signal: req.signal, timeoutMs: 10 * 60 * 1000 },
  );
  if (!existsSync(req.outputPath)) throw new Error('ffmpeg did not produce the rendered 3D topic video');
  const info = await probe(req.outputPath);
  return { outputPath: req.outputPath, durationSec: info.durationSec || durationSec, captionsPath };
}

/**
 * Stock-photo topic renderer: one real photo per chapter (resolved from the script's
 * stockQuery via Wikimedia Commons / Openverse and cached under DATA_DIR/cache/stock),
 * with the headline, key points, stat, progress bar and word-highlighted captions drawn
 * over it. Chapters without a usable photo get a branded gradient card.
 */
async function renderTopicVideoStock(
  req: TopicRenderRequest,
  deps: TopicRenderDeps = {},
): Promise<TopicRenderResult> {
  const run = deps.runCommandImpl ?? runCommand;
  const probe = deps.probeMediaImpl ?? probeMedia;
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  const { width, height } = DIMENSIONS[req.format];
  mkdirSync(req.workDir, { recursive: true });
  mkdirSync(path.dirname(req.outputPath), { recursive: true });

  const voiceInfo = await probe(req.voiceoverPath);
  const durationSec = voiceInfo.durationSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('voiceover duration is missing');

  const words = captionWords(req.transcript.words, req.transcript.language);
  const captions = req.captions && req.captions.length > 0 ? req.captions : buildCaptionCues(words);
  const chapters = buildTopicChapters(req.script, durationSec);
  const captionsPath = path.join(req.workDir, 'captions-stock.ass');
  writeFileSync(
    captionsPath,
    buildAss(captions, {
      playResX: width,
      playResY: height,
      fontSize: req.format === 'short' ? 64 : 48,
      marginV: req.format === 'short' ? 240 : 90,
    }),
  );

  const dataDir =
    req.dataDir ?? process.env.DATA_DIR ?? path.resolve(process.cwd(), '../../data');
  const resolveStock = deps.resolveStockImagesImpl ?? resolveStockImages;
  const stock = await resolveStock({
    script: req.script,
    chapters,
    format: req.format,
    cacheDir: path.join(dataDir, 'cache', 'stock'),
    ...(req.signal ? { signal: req.signal } : {}),
    log: (message) => console.log(`[topic-render:stock] ${message}`),
  });
  const imageCount = stock.images.filter(Boolean).length;
  if (imageCount === 0) throw new Error('no stock images could be resolved');

  const projectDir = path.join(req.workDir, 'stock');
  rmSync(projectDir, { recursive: true, force: true });
  mkdirSync(path.join(projectDir, 'assets', 'img'), { recursive: true });
  mkdirSync(path.join(projectDir, 'assets', 'fonts'), { recursive: true });
  mkdirSync(path.join(projectDir, 'assets', 'vendor'), { recursive: true });

  const relativeImages = stock.images.map((image, index) => {
    if (!image) return null;
    const ext = path.extname(image.path) || '.jpg';
    const name = `ch-${index}${ext}`;
    copyFileSync(image.path, path.join(projectDir, 'assets', 'img', name));
    return `assets/img/${name}`;
  });

  writeFileSync(
    path.join(projectDir, 'index.html'),
    buildTopicStockHtml({
      script: req.script,
      captions,
      chapters,
      images: relativeImages,
      format: req.format,
      width,
      height,
      durationSec,
      ...(req.topic ? { topic: req.topic } : {}),
    }),
  );
  copyFileSync(resolveGsapPath(), path.join(projectDir, 'assets', 'vendor', 'gsap.min.js'));
  for (const font of ['Poppins-Bold.ttf', 'Poppins-ExtraBold.ttf', 'NotoSansDevanagari-Bold.ttf']) {
    copyFileSync(path.join(WORKER_FONTS_DIR, font), path.join(projectDir, 'assets', 'fonts', font));
  }

  const hfTmpDir = mkdtempSync(path.join(tmpdir(), 'vw-hfs-'));
  const graphicsPath = path.join(req.workDir, 'stock-render.mp4');
  rmSync(graphicsPath, { force: true });
  const browserPath = resolveBrowserPath();
  const hyperframesBin = resolveHyperframesBin();
  const renderArgs = [
    hyperframesBin,
    'render',
    projectDir,
    '-o',
    graphicsPath,
    '--fps',
    '30',
    '--format',
    'mp4',
    '--workers',
    process.env.HYPERFRAMES_STOCK_WORKERS ?? process.env.HYPERFRAMES_WORKERS ?? '2',
    '--quiet',
  ];
  const quality = process.env.HYPERFRAMES_QUALITY;
  if (quality) renderArgs.push('--quality', quality);
  try {
    await run(process.execPath, renderArgs, {
      signal: req.signal,
      timeoutMs: Number(process.env.HYPERFRAMES_STOCK_TIMEOUT_MS ?? process.env.HYPERFRAMES_TIMEOUT_MS ?? 45 * 60 * 1000),
      maxBuffer: 20 * 1024 * 1024,
      env: {
        ...process.env,
        ...(browserPath ? { HYPERFRAMES_BROWSER_PATH: browserPath } : {}),
        TMPDIR: hfTmpDir,
      },
    });
  } finally {
    rmSync(hfTmpDir, { recursive: true, force: true });
  }
  if (!existsSync(graphicsPath)) throw new Error('HyperFrames did not produce the stock topic video');
  const graphicsInfo = await probe(graphicsPath);
  if (!graphicsInfo.hasVideo) throw new Error('HyperFrames rendered no video stream');

  await run(
    ffmpeg,
    [
      '-y',
      '-i',
      graphicsPath,
      '-i',
      req.voiceoverPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-af',
      'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(durationSec),
      '-movflags',
      '+faststart',
      req.outputPath,
    ],
    { signal: req.signal, timeoutMs: 10 * 60 * 1000 },
  );
  if (!existsSync(req.outputPath)) throw new Error('ffmpeg did not produce the rendered topic video');
  const info = await probe(req.outputPath);
  return {
    outputPath: req.outputPath,
    durationSec: info.durationSec || durationSec,
    captionsPath,
    ...(stock.credits.length > 0 ? { stockCredits: stock.credits } : {}),
  };
}

/**
 * Animated-style topic renderer: a code-drawn data/finance explainer (big kinetic type,
 * editorial ink/paper palette, count-up numbers and bars parsed from the script's key
 * points, progress bar, chapter rail and word-highlighted captions). No photos or network.
 */
async function renderTopicVideoAnimated(
  req: TopicRenderRequest,
  deps: TopicRenderDeps = {},
): Promise<TopicRenderResult> {
  const run = deps.runCommandImpl ?? runCommand;
  const probe = deps.probeMediaImpl ?? probeMedia;
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  const { width, height } = DIMENSIONS[req.format];
  mkdirSync(req.workDir, { recursive: true });
  mkdirSync(path.dirname(req.outputPath), { recursive: true });

  const voiceInfo = await probe(req.voiceoverPath);
  const durationSec = voiceInfo.durationSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('voiceover duration is missing');

  const words = captionWords(req.transcript.words, req.transcript.language);
  const captions = req.captions && req.captions.length > 0 ? req.captions : buildCaptionCues(words);
  const chapters = buildTopicChapters(req.script, durationSec);
  const captionsPath = path.join(req.workDir, 'captions-animated.ass');
  writeFileSync(
    captionsPath,
    buildAss(captions, {
      playResX: width,
      playResY: height,
      fontSize: req.format === 'short' ? 64 : 48,
      marginV: req.format === 'short' ? 240 : 90,
    }),
  );

  const projectDir = path.join(req.workDir, 'animated');
  rmSync(projectDir, { recursive: true, force: true });
  mkdirSync(path.join(projectDir, 'assets', 'fonts'), { recursive: true });
  mkdirSync(path.join(projectDir, 'assets', 'vendor'), { recursive: true });

  writeFileSync(
    path.join(projectDir, 'index.html'),
    buildTopicAnimatedHtml({
      script: req.script,
      captions,
      chapters,
      format: req.format,
      width,
      height,
      durationSec,
      ...(req.topic ? { topic: req.topic } : {}),
      ...(req.animatedStyle ? { style: req.animatedStyle } : {}),
    }),
  );
  copyFileSync(resolveGsapPath(), path.join(projectDir, 'assets', 'vendor', 'gsap.min.js'));
  for (const font of ['Poppins-Bold.ttf', 'Poppins-ExtraBold.ttf', 'NotoSansDevanagari-Bold.ttf']) {
    copyFileSync(path.join(WORKER_FONTS_DIR, font), path.join(projectDir, 'assets', 'fonts', font));
  }

  const hfTmpDir = mkdtempSync(path.join(tmpdir(), 'vw-hfa-'));
  const graphicsPath = path.join(req.workDir, 'animated-render.mp4');
  rmSync(graphicsPath, { force: true });
  const browserPath = resolveBrowserPath();
  const hyperframesBin = resolveHyperframesBin();
  const renderArgs = [
    hyperframesBin,
    'render',
    projectDir,
    '-o',
    graphicsPath,
    '--fps',
    '30',
    '--format',
    'mp4',
    '--workers',
    process.env.HYPERFRAMES_ANIMATED_WORKERS ?? process.env.HYPERFRAMES_WORKERS ?? '2',
    '--quiet',
  ];
  const quality = process.env.HYPERFRAMES_QUALITY;
  if (quality) renderArgs.push('--quality', quality);
  try {
    await run(process.execPath, renderArgs, {
      signal: req.signal,
      timeoutMs: Number(process.env.HYPERFRAMES_ANIMATED_TIMEOUT_MS ?? process.env.HYPERFRAMES_TIMEOUT_MS ?? 45 * 60 * 1000),
      maxBuffer: 20 * 1024 * 1024,
      env: {
        ...process.env,
        ...(browserPath ? { HYPERFRAMES_BROWSER_PATH: browserPath } : {}),
        TMPDIR: hfTmpDir,
      },
    });
  } finally {
    rmSync(hfTmpDir, { recursive: true, force: true });
  }
  if (!existsSync(graphicsPath)) throw new Error('HyperFrames did not produce the animated topic video');
  const graphicsInfo = await probe(graphicsPath);
  if (!graphicsInfo.hasVideo) throw new Error('HyperFrames rendered no video stream');

  await run(
    ffmpeg,
    [
      '-y',
      '-i',
      graphicsPath,
      '-i',
      req.voiceoverPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-af',
      'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(durationSec),
      '-movflags',
      '+faststart',
      req.outputPath,
    ],
    { signal: req.signal, timeoutMs: 10 * 60 * 1000 },
  );
  if (!existsSync(req.outputPath)) throw new Error('ffmpeg did not produce the rendered topic video');
  const info = await probe(req.outputPath);
  return { outputPath: req.outputPath, durationSec: info.durationSec || durationSec, captionsPath };
}

export async function renderTopicVideo(
  req: TopicRenderRequest,
  deps: TopicRenderDeps = {},
): Promise<TopicRenderResult> {
  const mode = (process.env.TOPIC_RENDERER ?? 'auto').toLowerCase();
  if (mode === 'ass') return renderTopicVideoAss(req, deps);
  if (mode === 'hyperframes' || mode === '2d') return renderTopicVideoHyperframe(req, deps);
  if (mode === 'three' || mode === '3d') return renderTopicVideoThree(req, deps);
  if (mode === 'stock') return renderTopicVideoStock(req, deps);
  if (mode === 'animated') return renderTopicVideoAnimated(req, deps);
  if (req.renderer === 'animated') {
    try {
      return await renderTopicVideoAnimated(req, deps);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[topic-render] Animated render failed, trying stock: ${message}`);
    }
  }
  try {
    return await renderTopicVideoStock(req, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[topic-render] Stock render failed, trying Three.js: ${message}`);
  }
  try {
    return await renderTopicVideoThree(req, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[topic-render] Three.js render failed, trying 2D HyperFrames: ${message}`);
  }
  try {
    return await renderTopicVideoHyperframe(req, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[topic-render] 2D HyperFrames render failed, falling back to ASS: ${message}`);
    return renderTopicVideoAss(req, deps);
  }
}
