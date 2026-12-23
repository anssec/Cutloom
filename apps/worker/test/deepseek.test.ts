import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DeepSeekClient, DeepSeekError, DeepSeekValidationError } from '../src/llm/deepseek';

function responseWith(content: string, status = 200, usage = { prompt_tokens: 10, completion_tokens: 5 }) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }), { status });
}

describe('DeepSeekClient', () => {
  it('parses JSON and retries a schema-invalid reply', async () => {
    const calls: Array<{ url: string; init: any; body: any }> = [];
    const fetchImpl = async (url: any, init: any) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), init, body });
      const content = calls.length === 1 ? '{"wrong":1}' : '{"title":"ok","segments":[]}';
      return responseWith(content);
    };
    const client = new DeepSeekClient({ apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    const out = await client.completeJson({
      task: 't',
      system: 's',
      user: 'u',
      schema: z.object({ title: z.string(), segments: z.array(z.string()) }),
    });
    expect(out.data.title).toBe('ok');
    expect(out.usage).toEqual({ promptTokens: 10, completionTokens: 5 });
    expect(calls).toHaveLength(2);
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });
    expect(calls[0].body.model).toBe('deepseek-chat');
    expect(calls[0].body.messages[0]).toEqual({ role: 'system', content: 's' });
    expect(calls[0].init.headers.authorization).toBe('Bearer k');
    expect(calls[1].body.messages.length).toBeGreaterThan(2);
  });

  it('throws DeepSeekValidationError after exhausting repair retries', async () => {
    let count = 0;
    const fetchImpl = async () => {
      count++;
      return responseWith('{"wrong":1}');
    };
    const client = new DeepSeekClient({ apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(
      client.completeJson({ task: 't', system: 's', user: 'u', schema: z.object({ title: z.string() }) }),
    ).rejects.toBeInstanceOf(DeepSeekValidationError);
    expect(count).toBe(3);
  });

  it('does not log or leak the API key on failure', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchImpl = async () => new Response('nope', { status: 401 });
    const client = new DeepSeekClient({ apiKey: 'k-secret', fetchImpl: fetchImpl as unknown as typeof fetch });
    const error = await client
      .completeJson({ task: 't', system: 's', user: 'u', schema: z.object({ title: z.string() }) })
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(DeepSeekError);
    expect(String((error as Error).message)).not.toContain('k-secret');
    const logged = [...errorSpy.mock.calls, ...logSpy.mock.calls, ...warnSpy.mock.calls].flat().join(' ');
    expect(logged).not.toContain('k-secret');
    errorSpy.mockRestore();
    logSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('aborts promptly when the caller signal aborts', async () => {
    let calls = 0;
    const fetchImpl = async (_url: any, init: any) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    };
    const client = new DeepSeekClient({ apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    const controller = new AbortController();
    const promise = client.completeJson({
      task: 't',
      system: 's',
      user: 'u',
      schema: z.object({ title: z.string() }),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 20);
    await expect(promise).rejects.toBeInstanceOf(DeepSeekError);
    expect(calls).toBe(1);
  });

  it('fails fast on a non-retryable HTTP status', async () => {
    let count = 0;
    const fetchImpl = async () => {
      count++;
      return responseWith('', 400);
    };
    const client = new DeepSeekClient({ apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(
      client.completeJson({ task: 't', system: 's', user: 'u', schema: z.object({ title: z.string() }) }),
    ).rejects.toBeInstanceOf(DeepSeekError);
    expect(count).toBe(1);
  });
});
