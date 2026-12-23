import type { Db } from './connection';

export interface AddUsageInput {
  jobId: string;
  task: string;
  provider: string;
  model: string;
  units: number;
  estimatedCostUsd?: number;
}

export function addUsage(db: Db, input: AddUsageInput): void {
  db.prepare(
    'INSERT INTO usage (job_id, task, provider, model, units, estimated_cost_usd, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    input.jobId,
    input.task,
    input.provider,
    input.model,
    input.units,
    input.estimatedCostUsd ?? 0,
    new Date().toISOString(),
  );
}
