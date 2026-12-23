import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { JobFormat, TopicScript } from '@video-workflow/core/domain';
import type { IconTheme, TopicChapter } from './topicGraphics';

export interface StockCandidate {
  title: string;
  url: string;
  width: number;
  height: number;
  creator: string;
  license: string;
  licenseUrl?: string;
  sourceUrl: string;
  provider: 'wikimedia' | 'openverse';
  isSvg?: boolean;
}

export interface ResolvedStockImage {
  query: string;
  title: string;
  creator: string;
  license: string;
  licenseUrl?: string;
  sourceUrl: string;
  provider: 'wikimedia' | 'openverse';
  path: string;
}

export interface StockQueryPlan {
  chapterIndex: number;
  queries: string[];
  reuseChapterIndex?: number;
}

export interface ResolveStockOptions {
  script: TopicScript;
  chapters: TopicChapter[];
  format: JobFormat;
  /** Persistent cache directory, normally DATA_DIR/cache/stock. */
  cacheDir: string;
  signal?: AbortSignal;
  log?: (message: string) => void;
  fetchImpl?: typeof fetch;
  /** Delay between network requests to be polite to the free APIs. */
  delayMs?: number;
  timeoutMs?: number;
  retries?: number;
}

export interface ResolvedStockResult {
  /** One image (or null) per chapter, in chapter order. */
  images: Array<ResolvedStockImage | null>;
  credits: string[];
}

const USER_AGENT = 'Cutloom/0.1 (self-hosted topic video; stock image fetch)';
const ALLOWED_MIME = /^image\/(jpeg|png|webp)$/i;
const SVG_MIME = 'image/svg+xml';
const MIN_WIDTH = 800;
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

/**
 * Only accept licences that allow commercial use and derivatives (the photos are cropped
 * and graded). CC0, public domain, CC BY and CC BY-SA pass; anything NC/ND or unknown
 * is skipped.
 */
export function isUsableLicense(license: string | undefined): boolean {
  if (!license) return false;
  const upper = license.toUpperCase();
  if (/\bNC\b|\bND\b|NONCOMMERCIAL|NODERIV/i.test(upper)) return false;
  return /CC0|PUBLIC DOMAIN|NO RESTRICTIONS|CC[ -]?BY/.test(upper);
}

const THEME_QUERIES: Record<IconTheme, string> = {
  shield: 'cyber security',
  money: 'indian rupee banknotes',
  lock: 'padlock',
  router: 'wireless router',
  phone: 'smartphone',
  mail: 'email phishing',
  warning: 'hacker computer',
  key: 'fingerprint scanner',
  check: 'checklist',
  news: 'newspaper stack',
  ai: 'artificial intelligence',
  chat: 'smartphone',
  calendar: 'calendar',
  bolt: 'lightning',
  play: 'video camera',
  star: 'technology',
};

export function iconThemeQuery(theme: IconTheme): string {
  return THEME_QUERIES[theme] ?? THEME_QUERIES.star;
}

/** Keep a search query short and safe: letters, digits, spaces and hyphens, at most six words. */
export function sanitizeStockQuery(raw: string): string {
  const words = raw
    .replace(/[\u2018\u2019\u201c\u201d]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
  return words.join(' ').trim();
}

const QUERY_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'are', 'was', 'were',
  'will', 'have', 'has', 'had', 'not', 'but', 'its', 'their', 'our', 'out', 'into', 'than',
  'then', 'when', 'what', 'why', 'how', 'can', 'could', 'should', 'would', 'about', 'after',
  'before', 'over', 'under', 'more', 'most', 'new', 'old', 'one', 'two', 'three', 'own',
  'owns', 'half', 'does', 'did', 'doesnt', 'doesn', 'dont', 'don', 'is', 'isn', 'it', 'be',
  'or', 'on', 'in', 'of', 'to', 'a', 'an', 'at', 'by', 'as', 'up', 'close', 'animation',
  'comparison', 'office', 'photo', 'image', 'stock', 'background', 'view', 'shot', 'aren',
  'wasn', 'weren', 'won', 'cant', 'cannot', 'hasnt', 'havent', 'didnt', 'wont', 'youre',
  'theyre', 'weve', 'ive',
]);

/** Drop filler words so a long stockQuery becomes a searchable phrase. */
export function contentKeywords(raw: string, maxWords: number): string {
  const words = sanitizeStockQuery(raw)
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !QUERY_STOP_WORDS.has(word.toLowerCase()));
  return words
    .slice(0, maxWords)
    .join(' ')
    .trim()
    .toLowerCase();
}

function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/ies$/, 'y')
    .replace(/s$/, '');
}

function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map(normalizeWord)
    .filter((token) => token.length >= 3);
}

function sceneForChapter(script: TopicScript, chapter: TopicChapter) {
  if (chapter.kind !== 'scene' || chapter.sceneIndex === undefined) return undefined;
  return script.scenes[chapter.sceneIndex];
}

/**
 * Pick the search queries for every chapter. Scene chapters prefer the script's own
 * stockQuery, then shorter keyword versions of it, then the on-screen headline and
 * the chapter's icon theme. The hook uses keywords from the title first and falls back
 * to the first scene's query, and the CTA reuses the hook image so the video loops back
 * to where it started.
 */
export function deriveStockQueries(script: TopicScript, chapters: TopicChapter[]): StockQueryPlan[] {
  const plans: StockQueryPlan[] = [];
  const firstScene = script.scenes[0];
  chapters.forEach((chapter, chapterIndex) => {
    if (chapter.kind === 'cta' && chapters.length > 1) {
      plans.push({ chapterIndex, queries: [], reuseChapterIndex: 0 });
      return;
    }
    const scene = sceneForChapter(script, chapter);
    const raw: string[] = [];
    if (chapter.kind === 'hook') {
      raw.push(
        contentKeywords(script.title, 4),
        firstScene?.stockQuery ?? '',
        contentKeywords(firstScene?.stockQuery ?? '', 2),
        contentKeywords(script.hook, 4),
        iconThemeQuery(chapter.icon),
      );
    } else if (scene) {
      raw.push(
        scene.stockQuery ?? '',
        contentKeywords(scene.stockQuery ?? '', 4),
        contentKeywords(scene.stockQuery ?? '', 2),
        contentKeywords(scene.onScreenText ?? '', 4),
        iconThemeQuery(chapter.icon),
        contentKeywords(script.title, 3),
      );
    } else {
      raw.push(chapter.title, iconThemeQuery(chapter.icon), script.title);
    }
    const seen = new Set<string>();
    const queries: string[] = [];
    for (const item of raw) {
      const clean = sanitizeStockQuery(item);
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      queries.push(clean);
      if (queries.length >= 5) break;
    }
    plans.push({ chapterIndex, queries });
  });
  return plans;
}

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function metaValue(extmetadata: Record<string, { value?: string }> | undefined, key: string): string {
  const value = extmetadata?.[key]?.value;
  return typeof value === 'string' ? stripHtml(value) : '';
}

interface WikimediaPage {
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    height?: number;
    mime?: string;
    extmetadata?: Record<string, { value?: string }>;
  }>;
}

/**
 * Parse the MediaWiki imageinfo response into candidate photos. SVG works are allowed
 * through their PNG thumbnail (the thumburl) so maps and diagrams can be used; other
 * non-photo formats (PDF, TIFF, GIF) are skipped.
 */
export function parseWikimediaResponse(payload: unknown): StockCandidate[] {
  const data = payload as { query?: { pages?: Record<string, WikimediaPage> } } | null;
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== 'object') return [];
  const candidates: StockCandidate[] = [];
  for (const page of Object.values(pages)) {
    const info = page?.imageinfo?.[0];
    if (!info) continue;
    const mime = info.mime ?? '';
    const isSvg = mime === SVG_MIME;
    if (!ALLOWED_MIME.test(mime) && !isSvg) continue;
    const url = isSvg ? info.thumburl : info.thumburl || info.url;
    if (!url) continue;
    const width = info.width ?? 0;
    const height = info.height ?? 0;
    if (!isSvg && width > 0 && width < MIN_WIDTH) continue;
    const license = metaValue(info.extmetadata, 'LicenseShortName');
    if (!isUsableLicense(license)) continue;
    candidates.push({
      title: (page.title ?? '').replace(/^File:/i, ''),
      url,
      width,
      height,
      creator: metaValue(info.extmetadata, 'Artist') || 'Unknown author',
      license,
      licenseUrl: metaValue(info.extmetadata, 'LicenseUrl') || undefined,
      sourceUrl: info.descriptionurl ?? info.url ?? url,
      provider: 'wikimedia',
      ...(isSvg ? { isSvg: true } : {}),
    });
  }
  return candidates;
}

interface OpenverseResult {
  title?: string;
  url?: string;
  thumbnail?: string;
  creator?: string;
  license?: string;
  license_url?: string;
  foreign_landing_url?: string;
  width?: number;
  height?: number;
}

function openverseLicense(code: string | undefined): string {
  if (!code) return 'Unknown licence';
  const clean = code.toLowerCase();
  if (clean === 'cc0') return 'CC0';
  if (clean === 'pdm') return 'Public domain';
  return `CC ${clean.toUpperCase()}`;
}

/** Parse an Openverse image search response into candidate photos. */
export function parseOpenverseResponse(payload: unknown): StockCandidate[] {
  const data = payload as { results?: OpenverseResult[] } | null;
  if (!Array.isArray(data?.results)) return [];
  const candidates: StockCandidate[] = [];
  for (const result of data.results) {
    const url = result.url || result.thumbnail;
    if (!url) continue;
    const width = result.width ?? 0;
    const height = result.height ?? 0;
    if (width > 0 && width < MIN_WIDTH) continue;
    const license = openverseLicense(result.license);
    if (!isUsableLicense(license)) continue;
    candidates.push({
      title: result.title ?? 'Untitled',
      url,
      width,
      height,
      creator: result.creator ?? 'Unknown author',
      license,
      licenseUrl: result.license_url || undefined,
      sourceUrl: result.foreign_landing_url ?? url,
      provider: 'openverse',
    });
  }
  return candidates;
}

/**
 * Score candidates for the format and query, then return them best-first. Portrait
 * sources are preferred for vertical shorts, landscape for long-form, and photos whose
 * title actually mentions a query word beat generic matches. Equal scores keep the
 * search engine's own order.
 */
export function rankStockCandidates(
  candidates: StockCandidate[],
  query: string,
  format: JobFormat,
): StockCandidate[] {
  const tokens = queryTokens(query);
  const scored = candidates.map((candidate) => {
    let score = 0;
    const portrait = candidate.height > candidate.width;
    const landscape = candidate.width > candidate.height;
    if (format === 'short') {
      if (portrait) score += 3;
      else if (candidate.width === candidate.height) score += 1;
    } else {
      if (landscape) score += 3;
      else if (candidate.width === candidate.height) score += 1;
    }
    if (candidate.width >= 1600) score += 1;
    if (candidate.provider === 'wikimedia') score += 0.5;
    if (!candidate.isSvg) score += 1;
    const titleWords = new Set(candidate.title.split(/\s+/).map(normalizeWord));
    tokens.forEach((token, index) => {
      if (titleWords.has(token)) {
        score += 2;
        if (index === 0) score += 1;
      }
    });
    return { candidate, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.candidate);
}

/**
 * A candidate is relevant when its title contains the query's first (subject) word.
 * That rejects off-topic matches that only share a generic later word (for example a
 * conference photo for "india map states", or an astronomy chart for "business charts").
 */
function isRelevant(candidate: StockCandidate, query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const titleWords = new Set(candidate.title.split(/\s+/).map(normalizeWord));
  return titleWords.has(tokens[0]!);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface FetchJsonOptions {
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
  timeoutMs: number;
  retries: number;
  delayMs: number;
  /** Openverse has a tiny anonymous quota; do not retry its 429 responses. */
  retryOn429?: boolean;
}

async function fetchJsonWithRetry(url: string, opts: FetchJsonOptions): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= opts.retries; attempt++) {
    try {
      const timeout = AbortSignal.timeout(opts.timeoutMs);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
      const response = await opts.fetchImpl(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal,
      });
      if (response.status === 429) {
        if (opts.retryOn429 === false) throw new Error('HTTP 429');
        throw new Error('HTTP 429');
      }
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as { error?: unknown };
      // MediaWiki can report search overload with HTTP 200 and an error object.
      if (payload && typeof payload === 'object' && 'error' in payload) {
        throw new Error('search backend reported an error');
      }
      return payload;
    } catch (error) {
      lastError = error;
      if (opts.signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (message === 'HTTP 429' && opts.retryOn429 === false) throw error;
      if (attempt < opts.retries) {
        await sleep(opts.delayMs * (attempt + 1), opts.signal);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function openverseSearchUrl(query: string, limit: number): string {
  const params = new URLSearchParams({
    q: query,
    page_size: String(limit),
    license: 'cc0,pdm,by,by-sa',
  });
  return `https://api.openverse.org/v1/images/?${params.toString()}`;
}

function wikimediaRestSearchUrl(query: string, limit: number): string {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return `https://api.wikimedia.org/core/v1/commons/search/page?${params.toString()}`;
}

function wikimediaImageInfoUrl(titles: string[]): string {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    titles: titles.join('|'),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    iiurlwidth: '2000',
  });
  return `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
}

function wikimediaActionSearchUrl(query: string, limit: number): string {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    iiurlwidth: '2000',
  });
  return `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
}

export interface StockSearchDeps {
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
  timeoutMs: number;
  retries: number;
  delayMs: number;
}

/** Openverse has good stock relevance but only 10 anonymous searches a day. */
async function searchOpenverse(query: string, deps: StockSearchDeps): Promise<StockCandidate[]> {
  const payload = await fetchJsonWithRetry(openverseSearchUrl(query, 10), {
    ...deps,
    retries: 1,
    retryOn429: false,
  });
  return parseOpenverseResponse(payload);
}

/**
 * Wikimedia's REST search stays available when the action API search is busy. It returns
 * ranked page titles, then one batch imageinfo call fetches sizes, thumbnails and
 * attribution for those titles.
 */
async function searchWikimediaRest(query: string, deps: StockSearchDeps): Promise<StockCandidate[]> {
  const payload = await fetchJsonWithRetry(wikimediaRestSearchUrl(query, 12), {
    ...deps,
    retries: Math.max(1, deps.retries),
  });
  const pages = (payload as { pages?: Array<{ title?: string }> } | null)?.pages ?? [];
  const titles = pages
    .map((page) => page.title)
    .filter((title): title is string => typeof title === 'string' && title.startsWith('File:'))
    .slice(0, 10);
  if (titles.length === 0) return [];
  const infoPayload = await fetchJsonWithRetry(wikimediaImageInfoUrl(titles), deps);
  const candidates = parseWikimediaResponse(infoPayload);
  const order = new Map(titles.map((title, index) => [title.toLowerCase(), index]));
  candidates.sort((a, b) => {
    const aIndex = order.get(`file:${a.title}`.toLowerCase()) ?? 999;
    const bIndex = order.get(`file:${b.title}`.toLowerCase()) ?? 999;
    return aIndex - bIndex;
  });
  return candidates;
}

async function searchWikimediaAction(query: string, deps: StockSearchDeps): Promise<StockCandidate[]> {
  const payload = await fetchJsonWithRetry(wikimediaActionSearchUrl(query, 10), deps);
  return parseWikimediaResponse(payload);
}

/**
 * Try the providers in order: Openverse (best stock relevance, tiny quota), then
 * Wikimedia REST search, then the Wikimedia action-API search. Each provider's
 * results are ranked and filtered for at least one query-word match in the title.
 */
export async function searchStockCandidates(
  query: string,
  format: JobFormat,
  deps: StockSearchDeps,
): Promise<StockCandidate[]> {
  const providers: Array<() => Promise<StockCandidate[]>> = [
    () => searchOpenverse(query, deps),
    () => searchWikimediaRest(query, deps),
    () => searchWikimediaAction(query, deps),
  ];
  for (const provider of providers) {
    try {
      const candidates = await provider();
      const ranked = rankStockCandidates(candidates, query, format).filter((candidate) =>
        isRelevant(candidate, query),
      );
      if (ranked.length > 0) return ranked;
    } catch {
      // Try the next provider; the caller logs the final outcome.
    }
  }
  return [];
}

function cacheKey(format: JobFormat, query: string): string {
  return createHash('sha1').update(`${format}:${query.toLowerCase()}`).digest('hex');
}

function cachePaths(cacheDir: string, key: string): { meta: string; image: string } {
  return {
    meta: path.join(cacheDir, `${key}.json`),
    image: path.join(cacheDir, key),
  };
}

interface CacheRecord {
  file: string;
  query: string;
  title: string;
  creator: string;
  license: string;
  licenseUrl?: string;
  sourceUrl: string;
  provider: 'wikimedia' | 'openverse';
}

function readCache(cacheDir: string, format: JobFormat, query: string): ResolvedStockImage | null {
  const key = cacheKey(format, query);
  const paths = cachePaths(cacheDir, key);
  if (!existsSync(paths.meta)) return null;
  try {
    const record = JSON.parse(readFileSync(paths.meta, 'utf8')) as CacheRecord;
    const imagePath = path.join(cacheDir, record.file);
    if (!record.file || !existsSync(imagePath)) return null;
    return {
      query,
      title: record.title,
      creator: record.creator,
      license: record.license,
      ...(record.licenseUrl ? { licenseUrl: record.licenseUrl } : {}),
      sourceUrl: record.sourceUrl,
      provider: record.provider,
      path: imagePath,
    };
  } catch {
    return null;
  }
}

async function downloadImage(
  candidate: StockCandidate,
  cacheDir: string,
  format: JobFormat,
  query: string,
  deps: StockSearchDeps,
): Promise<ResolvedStockImage> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= deps.retries; attempt++) {
    try {
      const timeout = AbortSignal.timeout(deps.timeoutMs);
      const signal = deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout;
      const response = await deps.fetchImpl(candidate.url, {
        headers: { 'User-Agent': USER_AGENT },
        signal,
      });
      if (!response.ok) throw new Error(`image download failed: HTTP ${response.status}`);
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType && !ALLOWED_MIME.test(contentType)) {
        throw new Error(`unsupported image type: ${contentType}`);
      }
      const declaredLength = Number(response.headers.get('content-length') ?? 0);
      if (declaredLength > MAX_IMAGE_BYTES) throw new Error('image is too large');
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 5000) throw new Error('downloaded image is too small');
      if (buffer.length > MAX_IMAGE_BYTES) throw new Error('image is too large');
      const ext = contentType.includes('png')
        ? '.png'
        : contentType.includes('webp')
          ? '.webp'
          : '.jpg';
      const key = cacheKey(format, query);
      const paths = cachePaths(cacheDir, key);
      const fileName = `${key}${ext}`;
      const finalPath = path.join(cacheDir, fileName);
      const tmpPath = `${finalPath}.tmp-${process.pid}`;
      writeFileSync(tmpPath, buffer);
      renameSync(tmpPath, finalPath);
      const record: CacheRecord = {
        file: fileName,
        query,
        title: candidate.title,
        creator: candidate.creator,
        license: candidate.license,
        ...(candidate.licenseUrl ? { licenseUrl: candidate.licenseUrl } : {}),
        sourceUrl: candidate.sourceUrl,
        provider: candidate.provider,
      };
      writeFileSync(paths.meta, JSON.stringify(record, null, 2));
      return {
        query,
        title: candidate.title,
        creator: candidate.creator,
        license: candidate.license,
        ...(candidate.licenseUrl ? { licenseUrl: candidate.licenseUrl } : {}),
        sourceUrl: candidate.sourceUrl,
        provider: candidate.provider,
        path: finalPath,
      };
    } catch (error) {
      lastError = error;
      if (deps.signal?.aborted) throw error;
      if (attempt < deps.retries) {
        await sleep(deps.delayMs * (attempt + 1), deps.signal);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export function formatStockCredit(image: ResolvedStockImage): string {
  return `"${image.title}" by ${image.creator} (${image.license}) - ${image.sourceUrl}`;
}

/**
 * Resolve one stock photo per chapter. Uses the persistent cache when available,
 * searches the providers for each query variant in order, downloads the best ranked
 * candidate, and never throws for a single missing chapter: that chapter simply gets
 * the branded gradient fallback in the composition.
 */
export async function resolveStockImages(opts: ResolveStockOptions): Promise<ResolvedStockResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const delayMs = opts.delayMs ?? 250;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const retries = opts.retries ?? 2;
  const searchDeps: StockSearchDeps = {
    fetchImpl,
    ...(opts.signal ? { signal: opts.signal } : {}),
    timeoutMs,
    retries,
    delayMs,
  };
  mkdirSync(opts.cacheDir, { recursive: true });

  const plans = deriveStockQueries(opts.script, opts.chapters);
  const images: Array<ResolvedStockImage | null> = new Array(opts.chapters.length).fill(null);
  const byQuery = new Map<string, ResolvedStockImage | null>();
  const credits: string[] = [];
  let networkUsed = false;

  for (const plan of plans) {
    if (plan.reuseChapterIndex !== undefined) {
      images[plan.chapterIndex] = images[plan.reuseChapterIndex] ?? null;
      continue;
    }
    let found: ResolvedStockImage | null = null;
    for (const query of plan.queries) {
      if (byQuery.has(query)) {
        found = byQuery.get(query) ?? null;
        if (found) break;
        continue;
      }
      const cached = readCache(opts.cacheDir, opts.format, query);
      if (cached) {
        byQuery.set(query, cached);
        found = cached;
        break;
      }
      if (networkUsed && delayMs > 0) {
        await sleep(delayMs, opts.signal);
      }
      networkUsed = true;
      try {
        const candidates = await searchStockCandidates(query, opts.format, searchDeps);
        for (const candidate of candidates.slice(0, 3)) {
          try {
            const downloaded = await downloadImage(candidate, opts.cacheDir, opts.format, query, searchDeps);
            byQuery.set(query, downloaded);
            found = downloaded;
            break;
          } catch (error) {
            opts.log?.(
              `stock image download failed for "${query}": ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        }
      } catch (error) {
        opts.log?.(
          `stock search failed for "${query}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (found) {
        byQuery.set(query, found);
        break;
      }
      byQuery.set(query, null);
    }
    images[plan.chapterIndex] = found;
    if (found) {
      const credit = formatStockCredit(found);
      if (!credits.includes(credit)) credits.push(credit);
      opts.log?.(`stock photo for chapter ${plan.chapterIndex + 1}: ${found.title} (${found.license})`);
    } else {
      opts.log?.(`no stock photo found for chapter ${plan.chapterIndex + 1}; using the gradient card`);
    }
  }
  return { images, credits };
}
