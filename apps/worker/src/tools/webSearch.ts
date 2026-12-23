export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x2F;/g, '/')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}

function stripHtml(text: string): string {
  return decodeEntities(
    text
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' '),
  ).trim();
}

function extractHref(attributes: string): string | null {
  const match = /href="([^"]+)"/.exec(attributes);
  return match ? decodeEntities(match[1]) : null;
}

function cleanDuckDuckGoUrl(raw: string): string | null {
  let value = raw.trim();
  if (value.startsWith('//')) value = `https:${value}`;
  try {
    const url = new URL(value);
    if (url.hostname.endsWith('duckduckgo.com')) {
      const target = url.searchParams.get('uddg');
      if (target) return decodeURIComponent(target);
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function parseDuckDuckGoHtml(html: string): WebSearchResult[] {
  const links: Array<{ title: string; url: string }> = [];
  const snippets: string[] = [];
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const attributes = match[1];
    const inner = match[2];
    if (/class="[^"]*result__a[^"]*"/i.test(attributes)) {
      const href = extractHref(attributes);
      const url = href ? cleanDuckDuckGoUrl(href) : null;
      const title = stripHtml(inner);
      if (url && title) links.push({ title, url });
    } else if (/class="[^"]*result__snippet[^"]*"/i.test(attributes)) {
      snippets.push(stripHtml(inner));
    }
  }
  return links.map((link, index) => ({
    title: link.title,
    url: link.url,
    snippet: snippets[index] ?? '',
  }));
}

export function parseRssItems(xml: string): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  const itemRe = /<item\b[\s\S]*?<\/item>/gi;
  const items = xml.match(itemRe) ?? [];
  for (const item of items) {
    const title = /<title>([\s\S]*?)<\/title>/i.exec(item)?.[1] ?? '';
    const link = /<link>([\s\S]*?)<\/link>/i.exec(item)?.[1] ?? '';
    const description = /<description>([\s\S]*?)<\/description>/i.exec(item)?.[1] ?? '';
    const cleanTitle = stripHtml(title);
    const cleanLink = stripHtml(link);
    if (!cleanTitle || !cleanLink || !/^https?:\/\//i.test(cleanLink)) continue;
    results.push({ title: cleanTitle, url: cleanLink, snippet: stripHtml(description) });
  }
  return results;
}

async function fetchText(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const response = await fetchImpl(url, {
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-IN,en;q=0.9,hi;q=0.8',
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

export interface WebSearchOptions {
  limit?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export async function searchWeb(query: string, opts: WebSearchOptions = {}): Promise<WebSearchResult[]> {
  const limit = Math.max(1, Math.min(10, opts.limit ?? 6));
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const seen = new Set<string>();
  const combined: WebSearchResult[] = [];
  const push = (items: WebSearchResult[]) => {
    for (const item of items) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      combined.push(item);
      if (combined.length >= limit) break;
    }
  };

  const ddgHtml = await fetchText(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    fetchImpl,
    timeoutMs,
    opts.signal,
  );
  if (ddgHtml) push(parseDuckDuckGoHtml(ddgHtml));
  if (combined.length >= limit) return combined;

  const newsXml = await fetchText(
    `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`,
    fetchImpl,
    timeoutMs,
    opts.signal,
  );
  if (newsXml) push(parseRssItems(newsXml));
  if (combined.length >= limit) return combined;

  const bingXml = await fetchText(
    `https://www.bing.com/search?format=rss&q=${encodeURIComponent(query)}`,
    fetchImpl,
    timeoutMs,
    opts.signal,
  );
  if (bingXml) push(parseRssItems(bingXml));
  return combined;
}
