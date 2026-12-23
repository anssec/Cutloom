import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection';
import { createJob, deleteJobPermanently, getJob } from '../src/db/jobs';
import {
  deleteSetting,
  getSetting,
  isWorkerAlive,
  setSetting,
  touchWorkerHeartbeat,
  WORKER_HEARTBEAT_TTL_MS,
} from '../src/db/settings';

const dirs: string[] = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vw-settings-'));
  dirs.push(dir);
  return openDb(join(dir, 'app.sqlite3'));
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('settings helpers', () => {
  it('stores, reads and deletes values', () => {
    const db = tempDb();
    expect(getSetting(db, 'missing')).toBeNull();
    expect(deleteSetting(db, 'missing')).toBeUndefined();
    expect(getSetting(db, 'missing')).toBeNull();
  });

  it('upserts an existing key', () => {
    const db = tempDb();
    setSetting(db, 'k', 'one');
    setSetting(db, 'k', 'two');
    expect(getSetting(db, 'k')).toBe('two');
  });

  it('tracks worker heartbeats', () => {
    const db = tempDb();
    expect(isWorkerAlive(db)).toBe(false);
    touchWorkerHeartbeat(db, new Date('2026-01-01T00:00:00.000Z'));
    expect(isWorkerAlive(db, { now: new Date('2026-01-01T00:00:05.000Z') })).toBe(true);
    expect(
      isWorkerAlive(db, {
        now: new Date(new Date('2026-01-01T00:00:00.000Z').getTime() + WORKER_HEARTBEAT_TTL_MS + 1),
      }),
    ).toBe(false);
  });

  it('ignores a corrupt heartbeat value', () => {
    const db = tempDb();
    setSetting(db, 'worker_heartbeat', 'not-a-date');
    expect(isWorkerAlive(db)).toBe(false);
  });
});

describe('deleteJobPermanently force', () => {
  it('refuses processing jobs by default and allows them with force', () => {
    const db = tempDb();
    const job = createJob(db, {
      mode: 'topic',
      format: 'short',
      targetDurationSec: 60,
      input: { topic: 'coffee history' },
    });
    expect(deleteJobPermanently(db, job.id)).toEqual({ ok: false, code: 'processing' });
    expect(getJob(db, job.id)).not.toBeNull();
    const forced = deleteJobPermanently(db, job.id, { force: true });
    expect(forced.ok).toBe(true);
    expect(getJob(db, job.id)).toBeNull();
  });
});
