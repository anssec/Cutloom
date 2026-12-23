import { randomUUID } from 'node:crypto';
import type { Db } from './connection';
import {
  canTransition,
  isProcessingState,
  PROCESSING_STATES,
  type CreateJobInput,
  type Job,
  type JobInput,
  type JobMode,
  type JobFormat,
  type JobState,
} from '../domain/job';

interface JobRow {
  id: string;
  mode: string;
  format: string;
  target_duration_sec: number;
  input_json: string;
  preset_id: string | null;
  visual_mode: string | null;
  make_reel: number;
  reel_target_sec: number | null;
  state: string;
  state_changed_at: string;
  error: string | null;
  error_state: string | null;
  cancel_requested: number;
  current_video_version: number;
  selected_video_version: number | null;
  current_reel_version: number | null;
  token_usage: number;
  created_at: string;
  updated_at: string;
}

export interface JobEvent {
  id: number;
  jobId: string;
  at: string;
  type: string;
  message: string;
}

export interface TransitionExtra {
  error?: string | null;
  errorState?: JobState | null;
  cancelRequested?: boolean;
}

export interface JobPatch {
  currentVideoVersion?: number;
  selectedVideoVersion?: number | null;
  currentReelVersion?: number | null;
  tokenUsage?: number;
  cancelRequested?: boolean;
  error?: string | null;
  errorState?: JobState | null;
}

function mapJob(row: JobRow): Job {
  return {
    id: row.id,
    mode: row.mode as JobMode,
    format: row.format as JobFormat,
    targetDurationSec: row.target_duration_sec,
    input: JSON.parse(row.input_json) as JobInput,
    presetId: row.preset_id,
    visualMode: row.visual_mode as Job['visualMode'],
    makeReel: row.make_reel !== 0,
    reelTargetSec: row.reel_target_sec,
    state: row.state as JobState,
    stateChangedAt: row.state_changed_at,
    error: row.error,
    errorState: row.error_state as JobState | null,
    cancelRequested: row.cancel_requested !== 0,
    currentVideoVersion: row.current_video_version,
    selectedVideoVersion: row.selected_video_version ?? null,
    currentReelVersion: row.current_reel_version,
    tokenUsage: row.token_usage,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createJob(db: Db, input: CreateJobInput): Job {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO jobs (
      id, mode, format, target_duration_sec, input_json, preset_id, visual_mode,
      make_reel, reel_target_sec, state, state_changed_at, cancel_requested,
      current_video_version, selected_video_version, current_reel_version, token_usage, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, NULL, 0, ?, ?)`,
  ).run(
    id,
    input.mode,
    input.format,
    input.targetDurationSec,
    JSON.stringify(input.input),
    input.presetId ?? null,
    input.visualMode ?? null,
    input.makeReel ? 1 : 0,
    input.reelTargetSec ?? null,
    input.mode === 'topic' ? 'researching' : 'ingesting',
    now,
    now,
    now,
  );
  addJobEvent(db, id, 'job_created', 'Job created');
  return getJob(db, id)!;
}

export function getJob(db: Db, id: string): Job | null {
  const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
  return row ? mapJob(row) : null;
}

export function listJobs(db: Db, limit = 50): Job[] {
  const rows = db
    .prepare('SELECT * FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT ?')
    .all(limit) as JobRow[];
  return rows.map(mapJob);
}

export function getNextProcessableJob(db: Db): Job | null {
  const placeholders = PROCESSING_STATES.map(() => '?').join(', ');
  const row = db
    .prepare(`SELECT * FROM jobs WHERE state IN (${placeholders}) ORDER BY created_at ASC, rowid ASC LIMIT 1`)
    .get(...PROCESSING_STATES) as JobRow | undefined;
  return row ? mapJob(row) : null;
}

export function transitionJob(
  db: Db,
  id: string,
  from: JobState,
  to: JobState,
  extra: TransitionExtra = {},
): boolean {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid job transition: ${from} -> ${to}`);
  }
  const now = new Date().toISOString();
  const sets = ['state = ?', 'state_changed_at = ?', 'updated_at = ?'];
  const params: Array<string | number | null> = [to, now, now];
  if ('error' in extra) {
    sets.push('error = ?');
    params.push(extra.error ?? null);
  }
  if ('errorState' in extra) {
    sets.push('error_state = ?');
    params.push(extra.errorState ?? null);
  }
  if ('cancelRequested' in extra) {
    sets.push('cancel_requested = ?');
    params.push(extra.cancelRequested ? 1 : 0);
  }
  const result = db
    .prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ? AND state = ?`)
    .run(...params, id, from);
  return result.changes > 0;
}

export function updateJob(db: Db, id: string, patch: JobPatch): boolean {
  const now = new Date().toISOString();
  const sets: string[] = [];
  const params: Array<string | number | null> = [];
  if (patch.currentVideoVersion !== undefined) {
    sets.push('current_video_version = ?');
    params.push(patch.currentVideoVersion);
  }
  if (patch.selectedVideoVersion !== undefined) {
    sets.push('selected_video_version = ?');
    params.push(patch.selectedVideoVersion);
  }
  if (patch.currentReelVersion !== undefined) {
    sets.push('current_reel_version = ?');
    params.push(patch.currentReelVersion);
  }
  if (patch.tokenUsage !== undefined) {
    sets.push('token_usage = ?');
    params.push(patch.tokenUsage);
  }
  if (patch.cancelRequested !== undefined) {
    sets.push('cancel_requested = ?');
    params.push(patch.cancelRequested ? 1 : 0);
  }
  if (patch.error !== undefined) {
    sets.push('error = ?');
    params.push(patch.error);
  }
  if (patch.errorState !== undefined) {
    sets.push('error_state = ?');
    params.push(patch.errorState);
  }
  if (sets.length === 0) return false;
  sets.push('updated_at = ?');
  params.push(now);
  const result = db.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
  return result.changes > 0;
}

export function addJobEvent(db: Db, jobId: string, type: string, message: string): void {
  db.prepare('INSERT INTO job_events (job_id, at, type, message) VALUES (?, ?, ?, ?)').run(
    jobId,
    new Date().toISOString(),
    type,
    message,
  );
}

export function listJobEvents(db: Db, jobId: string): JobEvent[] {
  const rows = db
    .prepare('SELECT id, job_id, at, type, message FROM job_events WHERE job_id = ? ORDER BY id ASC')
    .all(jobId) as Array<{ id: number; job_id: string; at: string; type: string; message: string }>;
  return rows.map((row) => ({ id: row.id, jobId: row.job_id, at: row.at, type: row.type, message: row.message }));
}

export type DeleteJobResult =
  | { ok: true; job: Job }
  | { ok: false; code: 'not_found' | 'processing' };

/**
 * Permanently removes a job and its database history. Files are removed by the caller
 * (web API) using the returned job id/input, because only it owns the data directory.
 */
export function deleteJobPermanently(
  db: Db,
  id: string,
  options: { force?: boolean } = {},
): DeleteJobResult {
  const job = getJob(db, id);
  if (!job) return { ok: false, code: 'not_found' };
  // Jobs in a processing state are only deletable when the caller has verified the
  // worker is gone (force) — otherwise a running step would keep writing into a
  // job directory that no longer exists.
  if (isProcessingState(job.state) && !options.force) return { ok: false, code: 'processing' };
  const run = db.transaction(() => {
    for (const table of ['usage', 'feedback', 'uploads', 'assets', 'versions', 'job_events']) {
      db.prepare(`DELETE FROM ${table} WHERE job_id = ?`).run(id);
    }
    db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  });
  run.immediate();
  return { ok: true, job };
}
