import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { openDb, type Db } from '@video-workflow/core/db';
import { dataDir } from './paths';

let db: Db | null = null;
let dbPath: string | null = null;

export function getDb(): Db {
  const target = path.join(dataDir(), 'app.sqlite3');
  if (db && dbPath === target) return db;
  if (db) {
    db.close();
    db = null;
    dbPath = null;
  }
  mkdirSync(path.dirname(target), { recursive: true });
  db = openDb(target);
  dbPath = target;
  return db;
}

export function resetDbForTests(): void {
  if (db) {
    db.close();
    db = null;
    dbPath = null;
  }
}
