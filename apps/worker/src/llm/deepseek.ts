import type { ZodType } from 'zod';
import { parseLlmJson } from './parse';

export class DeepSeekError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeepSeekError';
  }
}

export class DeepSeekValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeepSeekValidationError';
  }
}

export interface DeepSeekClientOptions {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}

export interface CompleteJsonArgs<T> {
  task: string;
  system: string;
  user: string;
  schema: ZodType<T>;
  temperature?: number;
  signal?: AbortSignal;
}

export interface JsonCompletion<T> {
  data: T;
  usage: { promptTokens: number; completionTokens: number };
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DeepSeekClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;

  constructor(opts: DeepSeekClientOptions) {
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? 'https://api.deepseek.com').replace(/\/+$/, '');
    this.model = opts.model ?? 'deepseek-chat';
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.maxRetries = opts.maxRetries ?? 2;
  }

  async completeJson<T>(args: CompleteJsonArgs<T>): Promise<JsonCompletion<T>> {
    const messages: ChatMessage[] = [
      { role: 'system', content: args.system },
      { role: 'user', content: args.user },
    ];
    let lastProblem = '';
    let response: Response | null = null;

    const request = (): Promise<Response> => {
      const timeout = AbortSignal.timeout(120_000);
      const signal = args.signal ? AbortSignal.any([timeout, args.signal]) : timeout;
      return this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: args.temperature ?? 0.4,
          response_format: { type: 'json_object' },
        }),
        signal,
      });
    };

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (args.signal?.aborted) {
        throw new DeepSeekError(`DeepSeek request aborted for task ${args.task}`);
      }
      try {
        response = await request();
      } catch (error) {
        if (args.signal?.aborted) {
          throw new DeepSeekError(`DeepSeek request aborted for task ${args.task}`);
        }
        if (attempt < this.maxRetries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw new DeepSeekError(
          `DeepSeek request failed for task ${args.task}: ${error instanceof Error ? error.message : 'network error'}`,
        );
      }

      if (!response.ok) {
        const status = response.status;
        const retryable = status === 429 || status >= 500;
        if (retryable && attempt < this.maxRetries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw new DeepSeekError(`DeepSeek request failed for task ${args.task} with HTTP ${status}`);
      }

      let content: unknown;
      let payload: unknown;
      try {
        payload = await response.json();
        const obj = payload as { choices?: Array<{ message?: { content?: unknown } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
        content = obj.choices?.[0]?.message?.content;
      } catch {
        lastProblem = 'the response body was not valid JSON';
        content = undefined;
      }

      if (typeof content === 'string') {
        let parsed: unknown;
        let parseOk = false;
        try {
          parsed = JSON.parse(content) as unknown;
          parseOk = true;
        } catch {
          lastProblem = 'the reply was not valid JSON';
        }
        if (parseOk) {
          const result = parseLlmJson(args.schema, parsed);
          if (result.ok) {
            const usage = (payload as { usage?: { prompt_tokens?: number; completion_tokens?: number } } | null)?.usage;
            return {
              data: result.data,
              usage: {
                promptTokens: Number(usage?.prompt_tokens ?? 0),
                completionTokens: Number(usage?.completion_tokens ?? 0),
              },
            };
          }
          lastProblem = result.message;
        }
      } else{
        lastProblem = lastProblem || 'the reply had no text content';
      }

      if (attempt < this.maxRetries) {
        messages.push({ role: 'assistant', content: typeof content === 'string' ? content : '' });
        messages.push({
          role: 'user',
          content: `Your previous reply was not valid JSON matching the required schema (${lastProblem}). Return only the JSON object requested for task ${args.task}.`,
        });
        continue;
      }
      throw new DeepSeekValidationError(`DeepSeek returned an invalid reply for task ${args.task}: ${lastProblem}`);
    }

    throw new DeepSeekValidationError(`DeepSeek returned an invalid reply for task ${args.task}: ${lastProblem}`);
  }
}
