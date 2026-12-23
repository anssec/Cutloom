import type { Db } from './connection';

export const WORKER_HEARTBEAT_KEY = 'worker_heartbeat';

/** Default time-to-live for a worker heartbeat before the worker is considered gone. */
export const WORKER_HEARTBEAT_TTL_MS = 30_000;

export function getSetting(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value?: string } | undefined;
  return typeof row?.value === 'string' ? row.value : null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function deleteSetting(db: Db, key: string): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

/** Record that the worker is alive right now. */
export function touchWorkerHeartbeat(db: Db, at: Date = new Date()): void {
  setSetting(db, WORKER_HEARTBEAT_KEY, at.toISOString());
}

export function getWorkerHeartbeat(db: Db): Date | null {
  const raw = getSetting(db, WORKER_HEARTBEAT_KEY);
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * True when the worker wrote a heartbeat recently enough that it should still be
 * considered running. Jobs that look "processing" while this is false are orphans
 * (worker crashed or was stopped) and can safely be forced out.
 */
export function isWorkerAlive(
  db: Db,
  options: { now?: Date; ttlMs?: number } = {},
): boolean {
  const heartbeat = getWorkerHeartbeat(db);
  if (!heartbeat) return false;
  const now = (options.now ?? new Date()).getTime();
  const ttl = options.ttlMs ?? WORKER_HEARTBEAT_TTL_MS;
  return now - heartbeat.getTime() <= ttl;
}
