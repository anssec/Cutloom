import { z, type ZodType } from 'zod';
import { DeepSeekClient, DeepSeekError, DeepSeekValidationError, type CompleteJsonArgs } from './deepseek';
import { runCommand } from '../tools/exec';
import { parseLlmJson } from './parse';

export interface LlmProvider {
  name: string;
  baseUrl: string;
  model: string;
  apiKeys: string[];
}

export function splitApiKeys(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,\s]+/)
    .map((key) => key.trim())
    .filter(Boolean);
}

export function loadLlmProviders(env: NodeJS.ProcessEnv = process.env): LlmProvider[] {
  const providers: LlmProvider[] = [];
  const harborKeys = splitApiKeys(env.TOKENHARBOR_API_KEYS ?? env.TOKENHARBOR_API_KEY);
  if (harborKeys.length > 0) {
    providers.push({
      name: 'tokenharbor',
      baseUrl: (env.TOKENHARBOR_BASE_URL ?? 'https://tokenharbor.ai/v1').replace(/\/+$/, ''),
      model: env.TOKENHARBOR_MODEL ?? 'deepseek-v4.1-flash:free',
      apiKeys: harborKeys,
    });
  }
  const routerKeys = splitApiKeys(env.TOKENROUTER_API_KEYS ?? env.TOKENROUTER_API_KEY);
  if (routerKeys.length > 0) {
    providers.push({
      name: 'tokenrouter',
      baseUrl: (env.TOKENROUTER_BASE_URL ?? 'https://api.tokenrouter.com/v1').replace(/\/+$/, ''),
      model: env.TOKENROUTER_MODEL ?? 'deepseek/deepseek-v4.1-flash-1214-free',
      apiKeys: routerKeys,
    });
  }
  if (env.DEEPSEEK_API_KEY) {
    providers.push({
      name: 'deepseek',
      baseUrl: (env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').replace(/\/+$/, ''),
      model: env.DEEPSEEK_MODEL ?? 'deepseek-chat',
      apiKeys: [env.DEEPSEEK_API_KEY],
    });
  }
  return providers;
}

export interface AntigravityOptions {
  command: string;
  model?: string;
  effort?: string;
  timeoutMs?: number;
  runCommandImpl?: typeof runCommand;
}

function parseJsonFromCli(stdout: string): unknown {
  const trimmed = stdout.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).reverse();
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      try {
        return JSON.parse(line);
      } catch {
        // Keep looking.
      }
    }
    throw new DeepSeekValidationError('Antigravity CLI did not return JSON');
  }
}

export async function completeWithAntigravity<T>(
  args: CompleteJsonArgs<T>,
  opts: AntigravityOptions,
): Promise<{
  data: T;
  usage: { promptTokens: number; completionTokens: number };
  provider: string;
  model: string;
}> {
  const schema = z.toJSONSchema(args.schema) as Record<string, unknown>;
  delete schema.$schema;
  const prompt = [
    args.system,
    '',
    args.user,
    '',
    'IMPORTANT: Do not use any tools, do not create files, and do not ask questions. Use only the information above.',
    'Respond with ONLY a JSON object that conforms to the provided JSON schema. Do not add prose before or after the JSON.',
  ].join('\n');
  const cliArgs = [
    `--print=${prompt}`,
    '--output-format',
    'json',
    '--print-timeout',
    `${Math.max(10, Math.floor((opts.timeoutMs ?? 150_000) / 1000))}s`,
    '--mode',
    'plan',
    '--disable-slash-commands',
    '--json-schema',
    JSON.stringify(schema),
  ];
  if (opts.model) cliArgs.push('--model', opts.model);
  if (opts.effort) cliArgs.push('--effort', opts.effort);
  const runner = opts.runCommandImpl ?? runCommand;
  let stdout: string;
  try {
    const result = await runner(opts.command, cliArgs, {
      signal: args.signal,
      timeoutMs: (opts.timeoutMs ?? 150_000) + 10_000,
      maxBuffer: 5 * 1024 * 1024,
    });
    stdout = result.stdout;
  } catch (error) {
    throw new DeepSeekError(
      `Antigravity CLI failed for task ${args.task}: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
  const outer = parseJsonFromCli(stdout) as {
    status?: string;
    response?: unknown;
    structured_output?: unknown;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  if (outer?.status && outer.status !== 'SUCCESS') {
    throw new DeepSeekError(`Antigravity CLI did not succeed for task ${args.task}: ${outer.status}`);
  }
  let candidate: unknown = outer?.structured_output;
  if (candidate === undefined) {
    candidate = outer?.response;
    if (typeof candidate === 'string') {
      const text = candidate;
      try {
        candidate = JSON.parse(text.trim());
      } catch {
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start >= 0 && end > start) {
          try {
            candidate = JSON.parse(text.slice(start, end + 1));
          } catch {
            candidate = undefined;
          }
        } else {
          candidate = undefined;
        }
      }
    }
  }
  const parsed = parseLlmJson(args.schema, candidate);
  if (!parsed.ok) {
    throw new DeepSeekValidationError(
      `Antigravity CLI returned an invalid reply for task ${args.task}: ${parsed.message}`,
    );
  }
  return {
    data: parsed.data,
    usage: {
      promptTokens: Number(outer?.usage?.input_tokens ?? 0),
      completionTokens: Number(outer?.usage?.output_tokens ?? 0),
    },
    provider: 'antigravity',
    model: opts.model ?? 'antigravity',
  };
}

export interface PooledLlmOptions {
  fetchImpl?: typeof fetch;
  maxRetriesPerKey?: number;
  antigravity?: AntigravityOptions;
  /** Tasks that should try Antigravity first, before the HTTP providers. */
  antigravityFirstTasks?: string[];
}

function cooldownMsFor(error: unknown): number {
  if (!(error instanceof Error)) return 5000;
  const status = /HTTP (\d{3})/.exec(error.message)?.[1];
  if (status === '429') return 60_000;
  if (status === '401' || status === '403') return 600_000;
  if (status && status.startsWith('5')) return 10_000;
  if (/aborted/i.test(error.message)) return 0;
  return 5000;
}

export class PooledLlmClient {
  private readonly providers: LlmProvider[];
  private readonly options: PooledLlmOptions;
  private keyCursor = 0;
  private readonly cooldowns = new Map<string, number>();

  constructor(providers: LlmProvider[], options: PooledLlmOptions = {}) {
    this.providers = providers;
    this.options = options;
  }

  private async completeWithProviders<T>(
    args: CompleteJsonArgs<T>,
  ): Promise<{
    data: T;
    usage: { promptTokens: number; completionTokens: number };
    provider: string;
    model: string;
  }> {
    let lastError: unknown = null;
    const now = Date.now();
    let anyAvailable = false;
    for (let pi = 0; pi < this.providers.length; pi++) {
      for (let ki = 0; ki < this.providers[pi].apiKeys.length; ki++) {
        if ((this.cooldowns.get(`${pi}:${ki}`) ?? 0) <= now) {
          anyAvailable = true;
          break;
        }
      }
      if (anyAvailable) break;
    }
    for (let pi = 0; pi < this.providers.length; pi++) {
      const provider = this.providers[pi];
      if (args.signal?.aborted) throw new DeepSeekError(`LLM request aborted for task ${args.task}`);
      const keyCount = provider.apiKeys.length;
      for (let attempt = 0; attempt < keyCount; attempt++) {
        const keyIndex = (this.keyCursor + attempt) % keyCount;
        const cooldownKey = `${pi}:${keyIndex}`;
        if (anyAvailable && (this.cooldowns.get(cooldownKey) ?? 0) > Date.now()) continue;
        const key = provider.apiKeys[keyIndex];
        const client = new DeepSeekClient({
          apiKey: key,
          baseUrl: provider.baseUrl,
          model: provider.model,
          fetchImpl: this.options.fetchImpl,
          maxRetries: this.options.maxRetriesPerKey ?? 0,
        });
        try {
          const result = await client.completeJson(args);
          this.keyCursor = (keyIndex + 1) % keyCount;
          this.cooldowns.delete(cooldownKey);
          return { ...result, provider: provider.name, model: provider.model };
        } catch (error) {
          lastError = error;
          if (args.signal?.aborted) throw error;
          if (error instanceof DeepSeekValidationError) break; // Another key of the same model would likely fail the same way.
          this.cooldowns.set(cooldownKey, Date.now() + cooldownMsFor(error));
        }
      }
    }
    if (lastError instanceof Error) throw lastError;
    throw new DeepSeekError('No LLM providers are configured');
  }

  async completeJson<T>(
    args: CompleteJsonArgs<T>,
  ): Promise<{
    data: T;
    usage: { promptTokens: number; completionTokens: number };
    provider: string;
    model: string;
  }> {
    const preferAntigravity =
      Boolean(this.options.antigravity) &&
      (this.options.antigravityFirstTasks ?? []).includes(args.task);
    let lastError: unknown = null;
    if (preferAntigravity && this.options.antigravity) {
      try {
        return await completeWithAntigravity(args, this.options.antigravity);
      } catch (error) {
        lastError = error;
        if (args.signal?.aborted) throw error;
      }
    }
    try {
      return await this.completeWithProviders(args);
    } catch (error) {
      lastError = error;
      if (args.signal?.aborted) throw error;
    }
    if (!preferAntigravity && this.options.antigravity) {
      try {
        return await completeWithAntigravity(args, this.options.antigravity);
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError instanceof Error) throw lastError;
    throw new DeepSeekError('No LLM providers are configured');
  }
}
