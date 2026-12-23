import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TopicScript } from '@video-workflow/core/domain';
import { buildTopicChapters } from '../src/media/topicGraphics';
import {
  contentKeywords,
  deriveStockQueries,
  formatStockCredit,
  isUsableLicense,
  parseOpenverseResponse,
  parseWikimediaResponse,
  rankStockCandidates,
  resolveStockImages,
  sanitizeStockQuery,
  searchStockCandidates,
} from '../src/media/stockImages';

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const script: TopicScript = {
  title: 'AI Hacking Se Pehle',
  hook: 'AI hacking se pehle taiyari karein.',
  scenes: [
    {
      narration: 'BBC ne report chhaapa.',
      onScreenText: 'BBC Future report',
      keyPoints: ['Security veterans interviewed'],
      stockQuery: 'newspaper stack',
    },
    {
      narration: 'Teen din ka cash rakho.',
      onScreenText: 'Keep cash at home',
      keyPoints: ['UPI backup'],
      stockQuery: 'indian rupee notes',
    },
    {
      narration: 'Router firmware check karo.',
      onScreenText: 'Check router firmware',
      keyPoints: ['Read model sticker'],
      stockQuery: 'wireless router',
    },
  ],
  cta: 'Comment ROUTER below.',
  titleOptions: [],
};

const wikimediaFixture = {
  query: {
    pages: {
      a: {
        title: 'File:Wireless router on a desk.jpg',
        imageinfo: [
          {
            url: 'https://upload.wikimedia.org/a.jpg',
            thumburl: 'https://thumb.wikimedia.org/a.jpg',
            descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg',
            width: 2000,
            height: 1500,
            mime: 'image/jpeg',
            extmetadata: {
              Artist: { value: '<a href="x">Evan Amos</a>' },
              LicenseShortName: { value: 'CC BY 2.0' },
              LicenseUrl: { value: 'https://creativecommons.org/licenses/by/2.0' },
            },
          },
        ],
      },
      b: {
        title: 'File:Router icon.svg',
        imageinfo: [{ url: 'https://upload.wikimedia.org/b.svg', width: 500, height: 500, mime: 'image/svg+xml' }],
      },
      c: {
        title: 'File:Too small.jpg',
        imageinfo: [{ url: 'https://upload.wikimedia.org/c.jpg', width: 300, height: 200, mime: 'image/jpeg' }],
      },
    },
  },
};

function imageResponse(): Response {
  return new Response(Buffer.alloc(6000, 7), {
    status: 200,
    headers: { 'content-type': 'image/jpeg' },
  });
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('stock image queries', () => {
  it('sanitises queries to short searchable phrases', () => {
    expect(sanitizeStockQuery('  "wireless"   router?!  ')).toBe('wireless router');
    expect(sanitizeStockQuery('one two three four five six seven eight')).toBe('one two three four five six');
    expect(sanitizeStockQuery('   ')).toBe('');
  });

  it('prefers the script stockQuery, then shorter keyword variants, then the theme keyword', () => {
    const chapters = buildTopicChapters(script, 30);
    const plans = deriveStockQueries(script, chapters);
    expect(plans[0]!.queries[0]).toBe('ai hacking se pehle');
    expect(plans[0]!.queries).toContain('newspaper stack');
    expect(plans[0]!.queries).toContain('hacker computer');
    const newsPlan = plans.find((plan) => plan.chapterIndex === 1)!;
    expect(newsPlan.queries[0]).toBe('newspaper stack');
    const cashPlan = plans.find((plan) => plan.chapterIndex === 2)!;
    expect(cashPlan.queries[0]).toBe('indian rupee notes');
    expect(cashPlan.queries).toContain('keep cash home');
    const ctaPlan = plans[plans.length - 1]!;
    expect(ctaPlan.reuseChapterIndex).toBe(0);
  });

  it('turns long stock queries into shorter content keyword variants', () => {
    expect(contentKeywords('stainless steel fermentation tanks brewery', 2)).toBe('stainless steel');
    expect(contentKeywords('beer bottles on bar shelf', 4)).toBe('beer bottles bar shelf');
    expect(contentKeywords('india map states animation', 4)).toBe('india map states');
    const longScript: TopicScript = {
      ...script,
      scenes: [
        {
          narration: 'A much longer narration sentence so the scene keeps its own chapter.',
          onScreenText: 'Long query',
          stockQuery: 'brewery bottling line beer bottles',
        },
      ],
    };
    const chapters = buildTopicChapters(longScript, 10);
    const plans = deriveStockQueries(longScript, chapters);
    const scenePlan = plans.find((plan) => plan.chapterIndex === 1)!;
    expect(scenePlan.queries[0]).toBe('brewery bottling line beer bottles');
    expect(scenePlan.queries).toContain('brewery bottling line beer');
    expect(scenePlan.queries).toContain('brewery bottling');
  });
});

describe('stock image search parsing', () => {
  it('keeps usable raster photos and SVG thumbnails, and strips HTML from attribution', () => {
    const candidates = parseWikimediaResponse({
      query: {
        pages: {
          ...wikimediaFixture.query.pages,
          svg: {
            title: 'File:India states map.svg',
            imageinfo: [
              {
                url: 'https://upload.wikimedia.org/map.svg',
                thumburl: 'https://thumb.wikimedia.org/map.png',
                width: 1200,
                height: 1400,
                mime: 'image/svg+xml',
                extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } },
              },
            ],
          },
          svgNoThumb: {
            title: 'File:No thumb.svg',
            imageinfo: [{ url: 'https://upload.wikimedia.org/x.svg', width: 900, height: 900, mime: 'image/svg+xml' }],
          },
        },
      },
    });
    expect(candidates.map((candidate) => candidate.title)).toEqual([
      'Wireless router on a desk.jpg',
      'India states map.svg',
    ]);
    expect(candidates[0]!.creator).toBe('Evan Amos');
    expect(candidates[0]!.license).toBe('CC BY 2.0');
    expect(candidates[0]!.url).toBe('https://thumb.wikimedia.org/a.jpg');
    expect(candidates[0]!.provider).toBe('wikimedia');
    expect(candidates[1]!.url).toBe('https://thumb.wikimedia.org/map.png');
  });

  it('rejects non-commercial and no-derivatives licences', () => {
    expect(isUsableLicense('CC BY 2.0')).toBe(true);
    expect(isUsableLicense('CC BY-SA 4.0')).toBe(true);
    expect(isUsableLicense('CC0')).toBe(true);
    expect(isUsableLicense('Public domain')).toBe(true);
    expect(isUsableLicense('CC BY-NC-ND')).toBe(false);
    expect(isUsableLicense('CC BY-NC-SA')).toBe(false);
    expect(isUsableLicense('CC BY-ND')).toBe(false);
    expect(isUsableLicense('Unknown licence')).toBe(false);
    const candidates = parseWikimediaResponse({
      query: {
        pages: {
          nc: {
            title: 'File:NC photo.jpg',
            imageinfo: [
              {
                url: 'https://upload.wikimedia.org/nc.jpg',
                width: 1600,
                height: 1200,
                mime: 'image/jpeg',
                extmetadata: { LicenseShortName: { value: 'CC BY-NC-SA 4.0' } },
              },
            ],
          },
        },
      },
    });
    expect(candidates).toEqual([]);
  });

  it('parses Openverse results', () => {
    const candidates = parseOpenverseResponse({
      results: [
        {
          title: 'Rupee notes',
          url: 'https://live.staticflickr.com/x.jpg',
          creator: 'Monito',
          license: 'by',
          license_url: 'https://creativecommons.org/licenses/by/2.0',
          foreign_landing_url: 'https://flickr.com/x',
          width: 1600,
          height: 1200,
        },
        { title: 'tiny', url: 'https://x/y.jpg', width: 100, height: 100 },
      ],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.license).toBe('CC BY');
    expect(candidates[0]!.provider).toBe('openverse');
  });

  it('searches Wikimedia REST and keeps the REST result order', async () => {
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.startsWith('https://api.openverse.org/')) {
        return jsonResponse({ results: [] });
      }
      if (url.startsWith('https://api.wikimedia.org/core/v1/commons/search/page')) {
        return jsonResponse({
          pages: [
            { title: 'File:Beer bottles second choice.jpg' },
            { title: 'File:Beer bottles first choice.jpg' },
            { title: 'Beer bottles' },
          ],
        });
      }
      if (url.startsWith('https://commons.wikimedia.org/w/api.php?action=query&format=json&titles=')) {
        return jsonResponse({
          query: {
            pages: {
              a: {
                title: 'File:Beer bottles first choice.jpg',
                imageinfo: [
                  {
                    url: 'https://upload.wikimedia.org/f.jpg',
                    width: 1600,
                    height: 1200,
                    mime: 'image/jpeg',
                    extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } },
                  },
                ],
              },
              b: {
                title: 'File:Beer bottles second choice.jpg',
                imageinfo: [
                  {
                    url: 'https://upload.wikimedia.org/s.jpg',
                    width: 1600,
                    height: 1200,
                    mime: 'image/jpeg',
                    extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } },
                  },
                ],
              },
            },
          },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const ranked = await searchStockCandidates('beer bottles', 'short', {
      fetchImpl: fakeFetch,
      timeoutMs: 5000,
      retries: 0,
      delayMs: 0,
    });
    expect(ranked.map((candidate) => candidate.title)).toEqual([
      'Beer bottles second choice.jpg',
      'Beer bottles first choice.jpg',
    ]);
    expect(calls.some((url) => url.includes('api.wikimedia.org/core/v1/commons/search/page'))).toBe(true);
    expect(calls.some((url) => url.includes('titles=File%3ABeer+bottles+second+choice.jpg'))).toBe(true);
  });

  it('ranks portrait photos higher for shorts and title matches higher overall', () => {
    const base = {
      url: 'https://x/a.jpg',
      width: 1600,
      height: 1600,
      creator: 'c',
      license: 'CC0',
      sourceUrl: 'https://x',
      provider: 'wikimedia' as const,
    };
    const portrait = { ...base, title: 'Wireless router', width: 1200, height: 2000 };
    const landscape = { ...base, title: 'Office desk', width: 2000, height: 1200 };
    expect(rankStockCandidates([landscape, portrait], 'wireless router', 'short')[0]!.title).toBe(
      'Wireless router',
    );
    expect(rankStockCandidates([portrait, landscape], 'wireless router', 'long')[0]!.title).toBe(
      'Wireless router',
    );
  });
});

describe('resolveStockImages', () => {
  it('searches, downloads into the cache, reuses the cache and returns credits', async () => {
    const cacheDir = mkdtempSync(path.join(tmpdir(), 'vw-stock-cache-'));
    dirs.push(cacheDir);
    const chapters = buildTopicChapters(script, 30);
    let searchCalls = 0;
    let imageCalls = 0;
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith('https://api.openverse.org/')) {
        searchCalls += 1;
        const query = new URL(url).searchParams.get('q') ?? '';
        return jsonResponse({
          results: [
            {
              title: `${query} photo`,
              url: 'https://images.example/photo.jpg',
              creator: 'Test Author',
              license: 'by',
              license_url: 'https://creativecommons.org/licenses/by/2.0',
              foreign_landing_url: 'https://example.com/photo',
              width: 1600,
              height: 1200,
            },
          ],
        });
      }
      if (url === 'https://images.example/photo.jpg') {
        imageCalls += 1;
        return imageResponse();
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const first = await resolveStockImages({
      script,
      chapters,
      format: 'short',
      cacheDir,
      fetchImpl: fakeFetch,
      delayMs: 0,
      retries: 0,
      timeoutMs: 5000,
    });
    expect(first.images).toHaveLength(chapters.length);
    expect(first.images.every((image) => image !== null)).toBe(true);
    expect(first.images[0]!.path.startsWith(cacheDir)).toBe(true);
    expect(existsSync(first.images[0]!.path)).toBe(true);
    expect(first.credits.length).toBeGreaterThan(0);
    expect(first.credits[0]).toContain('Test Author');
    expect(first.credits[0]).toContain('CC BY');
    expect(first.images[chapters.length - 1]!.path).toBe(first.images[0]!.path);
    expect(searchCalls).toBe(4);
    expect(imageCalls).toBe(4);
    expect(readFileSync(first.images[0]!.path).length).toBe(6000);

    const callsBefore = searchCalls + imageCalls;
    const second = await resolveStockImages({
      script,
      chapters,
      format: 'short',
      cacheDir,
      fetchImpl: fakeFetch,
      delayMs: 0,
      retries: 0,
      timeoutMs: 5000,
    });
    expect(searchCalls + imageCalls).toBe(callsBefore);
    expect(second.images.every((image) => image !== null)).toBe(true);
  });

  it('falls back to the next query and then to null without throwing', async () => {
    const cacheDir = mkdtempSync(path.join(tmpdir(), 'vw-stock-cache-'));
    dirs.push(cacheDir);
    const chapters = buildTopicChapters(script, 30);
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith('https://commons.wikimedia.org/')) {
        return jsonResponse({ error: { code: 'cirrussearch-too-busy-error' } });
      }
      if (url.startsWith('https://api.openverse.org/')) {
        return jsonResponse({ results: [] });
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const result = await resolveStockImages({
      script,
      chapters,
      format: 'long',
      cacheDir,
      fetchImpl: fakeFetch,
      delayMs: 0,
      retries: 0,
      timeoutMs: 5000,
    });
    expect(result.images).toEqual(chapters.map(() => null));
    expect(result.credits).toEqual([]);
  });

  it('formats a credit line', () => {
    expect(
      formatStockCredit({
        query: 'q',
        title: 'Photo',
        creator: 'Author',
        license: 'CC0',
        sourceUrl: 'https://example.com/p',
        provider: 'wikimedia',
        path: '/tmp/x.jpg',
      }),
    ).toBe('"Photo" by Author (CC0) - https://example.com/p');
  });
});
