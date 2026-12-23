import type { Db } from './connection';
import type { VersionKind } from '../domain/version';

export interface Version {
  id: number;
  jobId: string;
  kind: VersionKind;
  target: string;
  number: number;
  payload: unknown;
  payloadPath: string | null;
  createdBy: 'generated' | 'owner_edit';
  feedback: string | null;
  createdAt: string;
}

export interface AddVersionInput {
  jobId: string;
  kind: VersionKind;
  target?: string;
  number?: number;
  payload?: unknown;
  payloadPath?: string;
  createdBy: 'generated' | 'owner_edit';
  feedback?: string;
}

interface VersionRow {
  id: number;
  job_id: string;
  kind: string;
  target: string;
  number: number;
  payload_json: string | null;
  payload_path: string | null;
  created_by: string;
  feedback: string | null;
  created_at: string;
}

function mapVersion(row: VersionRow): Version {
  return {
    id: row.id,
    jobId: row.job_id,
    kind: row.kind as VersionKind,
    target: row.target,
    number: row.number,
    payload: row.payload_json === null ? null : (JSON.parse(row.payload_json) as unknown),
    payloadPath: row.payload_path,
    createdBy: row.created_by as Version['createdBy'],
    feedback: row.feedback,
    createdAt: row.created_at,
  };
}

export function addVersion(db: Db, input: AddVersionInput): Version {
  const target = input.kind === 'metadata' ? (input.target ?? '') : '';
  let number = input.number;
  if (number === undefined) {
    const max = db
      .prepare('SELECT COALESCE(MAX(number), 0) FROM versions WHERE job_id = ? AND kind = ? AND target = ?')
      .pluck()
      .get(input.jobId, input.kind, target) as number;
    number = max + 1;
  }
  const result = db
    .prepare(
      `INSERT INTO versions (job_id, kind, target, number, payload_json, payload_path, created_by, feedback, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.jobId,
      input.kind,
      target,
      number,
      input.payload === undefined ? null : JSON.stringify(input.payload),
      input.payloadPath ?? null,
      input.createdBy,
      input.feedback ?? null,
      new Date().toISOString(),
    );
  const row = db.prepare('SELECT * FROM versions WHERE id = ?').get(result.lastInsertRowid) as VersionRow;
  return mapVersion(row);
}

export function listVersions(
  db: Db,
  jobId: string,
  filter: { kind?: VersionKind; target?: string } = {},
): Version[] {
  const conditions = ['job_id = ?'];
  const params: string[] = [jobId];
  if (filter.kind !== undefined) {
    conditions.push('kind = ?');
    params.push(filter.kind);
  }
  if (filter.target !== undefined) {
    conditions.push('target = ?');
    params.push(filter.target);
  }
  const rows = db
    .prepare(`SELECT * FROM versions WHERE ${conditions.join(' AND ')} ORDER BY number ASC, id ASC`)
    .all(...params) as VersionRow[];
  return rows.map(mapVersion);
}

export function getLatestVersion(db: Db, jobId: string, kind: VersionKind, target?: string): Version | null {
  const resolvedTarget = kind === 'metadata' ? (target ?? '') : '';
  const row = db
    .prepare(
      'SELECT * FROM versions WHERE job_id = ? AND kind = ? AND target = ? ORDER BY number DESC, id DESC LIMIT 1',
    )
    .get(jobId, kind, resolvedTarget) as VersionRow | undefined;
  return row ? mapVersion(row) : null;
}
