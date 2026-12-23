import type { Db } from './connection';
import type { FeedbackAction, FeedbackTarget } from '../domain/version';

export interface Feedback {
  id: number;
  jobId: string;
  target: FeedbackTarget;
  versionBefore: number | null;
  text: string;
  action: FeedbackAction;
  createdAt: string;
}

export interface AddFeedbackInput {
  jobId: string;
  target: FeedbackTarget;
  versionBefore: number | null;
  text: string;
  action: FeedbackAction;
}

interface FeedbackRow {
  id: number;
  job_id: string;
  target: string;
  version_before: number | null;
  text: string;
  action: string;
  created_at: string;
}

function mapFeedback(row: FeedbackRow): Feedback {
  return {
    id: row.id,
    jobId: row.job_id,
    target: row.target as FeedbackTarget,
    versionBefore: row.version_before,
    text: row.text,
    action: row.action as FeedbackAction,
    createdAt: row.created_at,
  };
}

export function addFeedback(db: Db, input: AddFeedbackInput): Feedback {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO feedback (job_id, target, version_before, text, action, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(input.jobId, input.target, input.versionBefore, input.text, input.action, now);
  return {
    id: Number(result.lastInsertRowid),
    jobId: input.jobId,
    target: input.target,
    versionBefore: input.versionBefore,
    text: input.text,
    action: input.action,
    createdAt: now,
  };
}

export function listFeedback(db: Db, jobId: string): Feedback[] {
  const rows = db.prepare('SELECT * FROM feedback WHERE job_id = ? ORDER BY id ASC').all(jobId) as FeedbackRow[];
  return rows.map(mapFeedback);
}

export function getLatestFeedback(db: Db, jobId: string, target: FeedbackTarget): Feedback | null {
  const row = db
    .prepare('SELECT * FROM feedback WHERE job_id = ? AND target = ? ORDER BY id DESC LIMIT 1')
    .get(jobId, target) as FeedbackRow | undefined;
  return row ? mapFeedback(row) : null;
}
