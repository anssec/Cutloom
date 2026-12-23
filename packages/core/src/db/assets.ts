import { randomUUID } from 'node:crypto';
import type { Db } from './connection';
import type { AssetKind } from '../domain/version';

export interface Asset {
  id: string;
  jobId: string;
  kind: AssetKind;
  path: string;
  meta: unknown;
  createdAt: string;
}

export interface AddAssetInput {
  jobId: string;
  kind: AssetKind;
  path: string;
  meta?: unknown;
}

interface AssetRow {
  id: string;
  job_id: string;
  kind: string;
  path: string;
  meta_json: string | null;
  created_at: string;
}

function mapAsset(row: AssetRow): Asset {
  return {
    id: row.id,
    jobId: row.job_id,
    kind: row.kind as AssetKind,
    path: row.path,
    meta: row.meta_json === null ? null : (JSON.parse(row.meta_json) as unknown),
    createdAt: row.created_at,
  };
}

export function addAsset(db: Db, input: AddAssetInput): Asset {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO assets (id, job_id, kind, path, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    input.jobId,
    input.kind,
    input.path,
    input.meta === undefined ? null : JSON.stringify(input.meta),
    now,
  );
  return { id, jobId: input.jobId, kind: input.kind, path: input.path, meta: input.meta ?? null, createdAt: now };
}

export function getAsset(db: Db, id: string): Asset | null {
  const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as AssetRow | undefined;
  return row ? mapAsset(row) : null;
}

export function listAssets(db: Db, jobId: string, kind?: AssetKind): Asset[] {
  const rows = (
    kind === undefined
      ? db.prepare('SELECT * FROM assets WHERE job_id = ? ORDER BY created_at ASC, id ASC').all(jobId)
      : db.prepare('SELECT * FROM assets WHERE job_id = ? AND kind = ? ORDER BY created_at ASC, id ASC').all(jobId, kind)
  ) as AssetRow[];
  return rows.map(mapAsset);
}
