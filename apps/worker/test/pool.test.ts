import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { completeWithAntigravity, loadLlmProviders, PooledLlmClient } from '../src/llm/pool';
import type { runCommand } from '../src/tools/exec';

const schema = z.object({ title: z.string(), segments: z.array(z.string()) });
const args = { task: 'plan', system: 'sys', user: 'user', schema };

function response(content: string, status = 200) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }),
    { status },
  );
}

describe('loadLlmProviders', () => {
  it('parses multiple keys and orders tokenharbor, tokenrouter, then deepseek', () => {
    const providers = loadLlmProviders({
      TOKENHARBOR_API_KEYS: 'h1, h2\nh3',
      TOKENROUTER_API_KEYS: 'r1',
      DEEPSEEK_API_KEY: 'd1',
    } as NodeJS.ProcessEnv);
    expect(providers.map((p) => p.name)).toEqual(['tokenharbor', 'tokenrouter', 'deepseek']);
    expect(providers[0].apiKeys).toEqual(['h1', 'h2', 'h3']);
    expect(providers[0].baseUrl).toBe('https://tokenharbor.ai/v1');
    expect(providers[0].model).toBe('deepseek-v4.1-flash:free');
    expect(providers[1].baseUrl).toBe('https://api.tokenrouter.com/v1');
    expect(providers[1].model).toBe('deepseek/deepseek-v4.1-flash-1214-free');
  });

  it('returns no providers when nothing is configured', () => {
    expect(loadLlmProviders({} as NodeJS.ProcessEnv)).toEqual([]);
  });
});

describe('PooledLlmClient', () => {
  it('rotates to the next key and returns a valid reply', async () => {
    const calls: Array<{ key: string; model: string }> = [];
    const fetchImpl = async (_url: any, init: any) => {
      const body = JSON.parse(init.body);
      calls.push({ key: init.headers.authorization, model: body.model });
      if (calls.length === 1) return response('', 429);
      return response('{"title":"ok","segments":[]}');
    };
    const pool = new PooledLlmClient(
      [{ name: 'tokenharbor', baseUrl: 'https://tokenharbor.ai/v1', model: 'harbor-model', apiKeys: ['h1', 'h2'] }],
      { fetchImpl: fetchImpl as unknown as typeof fetch, maxRetriesPerKey: 0 },
    );
    const out = await pool.completeJson(args);
    expect(out.data.title).toBe('ok');
    expect(calls.map((c) => c.key)).toEqual(['Bearer h1', 'Bearer h2']);
    expect(calls[0].model).toBe('harbor-model');
  });

  it('skips a rate-limited key on the next call instead of hitting it again', async () => {
    const calls: string[] = [];
    const fetchImpl = async (_url: any, init: any) => {
      const key = init.headers.authorization;
      calls.push(String(key));
      if (key === 'Bearer h1') return response('', 429);
      return response('{"title":"ok","segments":[]}');
    };
    const pool = new PooledLlmClient(
      [{ name: 'tokenharbor', baseUrl: 'https://tokenharbor.ai/v1', model: 'harbor-model', apiKeys: ['h1', 'h2'] }],
      { fetchImpl: fetchImpl as unknown as typeof fetch, maxRetriesPerKey: 0 },
    );
    await pool.completeJson(args);
    await pool.completeJson(args);
    expect(calls).toEqual(['Bearer h1', 'Bearer h2', 'Bearer h2']);
  });

  it('falls back to the next provider when the first provider fails', async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: any) => {
      urls.push(String(url));
      if (urls.length === 1) return response('', 401);
      return response('{"title":"from-router","segments":["x"]}');
    };
    const pool = new PooledLlmClient(
      [
        { name: 'tokenharbor', baseUrl: 'https://tokenharbor.ai/v1', model: 'h', apiKeys: ['h1'] },
        { name: 'tokenrouter', baseUrl: 'https://api.tokenrouter.com/v1', model: 'r', apiKeys: ['r1'] },
      ],
      { fetchImpl: fetchImpl as unknown as typeof fetch, maxRetriesPerKey: 0 },
    );
    const out = await pool.completeJson(args);
    expect(out.data.title).toBe('from-router');
    expect(urls[0]).toContain('tokenharbor.ai');
    expect(urls[1]).toContain('api.tokenrouter.com');
  });

  it('falls back to Antigravity CLI when HTTP providers are exhausted', async () => {
    const calls: string[] = [];
    const fakeRun: typeof runCommand = async (command, cliArgs) => {
      calls.push(command);
      expect(cliArgs.some((a) => a.startsWith('--print='))).toBe(true);
      expect(cliArgs).toContain('--json-schema');
      expect(cliArgs).toContain('--output-format');
      return {
        stdout: JSON.stringify({
          status: 'SUCCESS',
          structured_output: { title: 'from-ag', segments: ['s'] },
          response: 'ignored chatter',
          usage: { input_tokens: 100, output_tokens: 20 },
        }),
        stderr: '',
      };
    };
    const pool = new PooledLlmClient([], {
      antigravity: { command: '/usr/local/bin/agy', runCommandImpl: fakeRun },
    });
    const out = await pool.completeJson(args);
    expect(out.data).toEqual({ title: 'from-ag', segments: ['s'] });
    expect(out.usage).toEqual({ promptTokens: 100, completionTokens: 20 });
    expect(calls).toEqual(['/usr/local/bin/agy']);
  });

  it('tries Antigravity first for configured tasks and reports provider and model', async () => {
    const calls: string[][] = [];
    const urls: string[] = [];
    const fakeRun: typeof runCommand = async (_command, cliArgs) => {
      calls.push(cliArgs);
      expect(cliArgs).toContain('--model');
      expect(cliArgs).toContain('gemini-4-hydrogen-high');
      expect(cliArgs).toContain('--effort');
      expect(cliArgs).toContain('high');
      return {
        stdout: JSON.stringify({
          status: 'SUCCESS',
          structured_output: { title: 'from-ag', segments: ['s'] },
          usage: { input_tokens: 50, output_tokens: 10 },
        }),
        stderr: '',
      };
    };
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input));
      return response('{}', 500);
    };
    const pool = new PooledLlmClient(
      [{ name: 'tokenharbor', baseUrl: 'https://tokenharbor.ai/v1', model: 'deepseek-v4.1-flash:free', apiKeys: ['k'] }],
      {
        fetchImpl,
        antigravity: {
          command: '/usr/local/bin/agy',
          model: 'gemini-4-hydrogen-high',
          effort: 'high',
          runCommandImpl: fakeRun,
        },
        antigravityFirstTasks: ['topic_subtopics'],
      },
    );
    const out = await pool.completeJson({ ...args, task: 'topic_subtopics' });
    expect(out.data).toEqual({ title: 'from-ag', segments: ['s'] });
    expect(out.provider).toBe('antigravity');
    expect(out.model).toBe('gemini-4-hydrogen-high');
    expect(calls).toHaveLength(1);
    expect(urls).toEqual([]);
  });

  it('supports Antigravity responses without structured_output', async () => {
    const fakeRun: typeof runCommand = async () => ({
      stdout: JSON.stringify({ status: 'SUCCESS', response: '{"title":"x","segments":[]}', usage: {} }),
      stderr: '',
    });
    const out = await completeWithAntigravity(args, { command: 'agy', runCommandImpl: fakeRun });
    expect(out.data).toEqual({ title: 'x', segments: [] });
  });
});
