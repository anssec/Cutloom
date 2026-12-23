import { describe, expect, it } from 'vitest';
import { parseDuckDuckGoHtml, parseRssItems, searchWeb } from '../src/tools/webSearch';

describe('web search parsers', () => {
  it('extracts DuckDuckGo results and decodes redirect links', () => {
    const html = `
      <div class="result">
        <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fai%3Fa%3D1&amp;rut=abc">AI <b>tools</b></a>
        <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fai">Latest &amp; greatest tools</a>
      </div>
      <div class="result">
        <a rel="nofollow" class="result__a" href="https://example.org/news">Second story</a>
        <a class="result__snippet">Another snippet</a>
      </div>
    `;
    const results = parseDuckDuckGoHtml(html);
    expect(results).toEqual([
      { title: 'AI tools', url: 'https://example.com/ai?a=1', snippet: 'Latest & greatest tools' },
      { title: 'Second story', url: 'https://example.org/news', snippet: 'Another snippet' },
    ]);
  });

  it('parses RSS items and strips HTML/CDATA', () => {
    const xml = `<rss><channel><item><title><![CDATA[Big news &amp; more]]></title><link>https://news.example/story</link><description>Line <b>one</b></description></item></channel></rss>`;
    expect(parseRssItems(xml)).toEqual([
      { title: 'Big news & more', url: 'https://news.example/story', snippet: 'Line one' },
    ]);
  });

  it('falls back to news RSS when DuckDuckGo returns nothing', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: any) => {
      calls.push(String(url));
      if (String(url).includes('duckduckgo')) return new Response('<html></html>', { status: 200 });
      return new Response(
        '<rss><channel><item><title>News story</title><link>https://news.example/a</link><description>Details</description></item></channel></rss>',
        { status: 200 },
      );
    };
    const results = await searchWeb('ai tools', { fetchImpl: fetchImpl as unknown as typeof fetch, limit: 3 });
    expect(results).toEqual([{ title: 'News story', url: 'https://news.example/a', snippet: 'Details' }]);
    expect(calls[0]).toContain('duckduckgo.com');
    expect(calls[1]).toContain('news.google.com');
  });
});
