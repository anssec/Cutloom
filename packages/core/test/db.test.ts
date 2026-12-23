import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection';

const dirs: string[] = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vw-db-'));
  dirs.push(dir);
  return join(dir, 'app.sqlite3');
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('openDb', () => {
  it('creates the schema, uses WAL and is idempotent', () => {
    const path = tempDb();
    const db1 = openDb(path);
    expect(db1.prepare('PRAGMA journal_mode').pluck().get()).toBe('wal');
    const tables = db1.prepare("SELECT name FROM sqlite_master WHERE type='table'").pluck().all();
    expect(tables).toEqual(
      expect.arrayContaining([
        'jobs',
        'job_events',
        'versions',
        'assets',
        'feedback',
        'usage',
        'presets',
        'samples',
        'uploads',
      ]),
    );
    db1.close();
    const db2 = openDb(path);
    expect(
      db2.prepare("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations'").pluck().get(),
    ).toBe(1);
    db2.close();
  });
});
