import type { ZodType } from 'zod';

/**
 * LLM replies regularly break hard schema limits by a few characters (e.g. a
 * 340-character field where the schema allows 320). Rather than failing the whole
 * job after the retry budget is gone, over-long strings are trimmed to the schema
 * maximum and the value is re-validated. Anything that still does not match stays
 * a validation error so the caller can retry or fail loudly.
 */
const MAX_TRIM_PASSES = 4;

interface Trim {
  path: Array<string | number>;
  max: number;
}

function collectTrims(issues: ReadonlyArray<unknown>): Trim[] {
  const trims: Trim[] = [];
  for (const raw of issues) {
    if (!raw || typeof raw !== 'object') continue;
    const issue = raw as { code?: unknown; maximum?: unknown; path?: unknown };
    if (issue.code !== 'too_big' || typeof issue.maximum !== 'number') continue;
    const path = Array.isArray(issue.path) ? (issue.path as Array<string | number>) : [];
    trims.push({ path, max: issue.maximum });
  }
  return trims;
}

function trimAt(root: unknown, path: ReadonlyArray<string | number>, max: number): boolean {
  if (path.length === 0) return false;
  let parent: unknown = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const key = path[i] as string | number;
    if (parent === null || typeof parent !== 'object') return false;
    parent = (parent as Record<string | number, unknown>)[key];
  }
  const lastKey = path[path.length - 1] as string | number;
  if (parent === null || typeof parent !== 'object') return false;
  const holder = parent as Record<string | number, unknown>;
  const current = holder[lastKey];
  if (typeof current === 'string') {
    if (current.length <= max) return false;
    holder[lastKey] = current.slice(0, max);
    return true;
  }
  if (Array.isArray(current)) {
    if (current.length <= max) return false;
    holder[lastKey] = current.slice(0, max);
    return true;
  }
  return false;
}

export type LlmParseResult<T> = { ok: true; data: T } | { ok: false; message: string };

function describeIssues(issues: ReadonlyArray<unknown>): string {
  const parts: string[] = [];
  for (const raw of issues) {
    if (!raw || typeof raw !== 'object') continue;
    const issue = raw as { path?: unknown; message?: unknown };
    const path = Array.isArray(issue.path) && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    parts.push(`${path}${typeof issue.message === 'string' ? issue.message : 'invalid value'}`);
  }
  const text = parts.join('; ');
  return text ? text.slice(0, 900) : 'the reply did not match the required schema';
}

export function parseLlmJson<T>(schema: ZodType<T>, candidate: unknown): LlmParseResult<T> {
  let value: unknown = candidate;
  for (let pass = 0; pass <= MAX_TRIM_PASSES; pass += 1) {
    const parsed = schema.safeParse(value);
    if (parsed.success) return { ok: true, data: parsed.data };
    const trims = collectTrims(parsed.error.issues);
    if (trims.length === 0) return { ok: false, message: describeIssues(parsed.error.issues) };
    let next: unknown;
    try {
      next = structuredClone(value);
    } catch {
      return { ok: false, message: describeIssues(parsed.error.issues) };
    }
    let changed = false;
    for (const trim of trims) {
      if (trimAt(next, trim.path, trim.max)) changed = true;
    }
    if (!changed) return { ok: false, message: describeIssues(parsed.error.issues) };
    value = next;
  }
  const final = schema.safeParse(value);
  if (final.success) return { ok: true, data: final.data };
  return { ok: false, message: describeIssues(final.error.issues) };
}
