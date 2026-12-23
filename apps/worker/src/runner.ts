import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  addJobEvent,
  getJob,
  getNextProcessableJob,
  transitionJob,
  type Db,
} from '@video-workflow/core/db';
import { canTransition, isProcessingState, type Job, type JobState } from '@video-workflow/core/domain';

export interface StepContext {
  db: Db;
  job: Job;
  dataDir: string;
  signal: AbortSignal;
  log: (line: string) => void;
}

export type StepHandler = (ctx: StepContext) => Promise<void>;

export interface WorkerRuntime {
  steps: Partial<Record<JobState, StepHandler>>;
  pollMs?: number;
  cancelPollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  dataDir?: string;
}

function createLogger(db: Db, jobId: string, dataDir: string): (line: string) => void {
  const logDir = path.join(dataDir, 'jobs', jobId, 'logs');
  const logPath = path.join(logDir, 'worker.log');
  let ready = false;
  return (line: string) => {
    const text = `[${new Date().toISOString()}] ${line}`;
    console.log(`[job ${jobId.slice(0, 8)}] ${line}`);
    try {
      if (!ready) {
        mkdirSync(logDir, { recursive: true });
        ready = true;
      }
      appendFileSync(logPath, `${text}\n`);
    } catch {
      // Logging must never crash a job.
    }
  };
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 1000) || 'Unknown error';
}

export async function runNextJob(db: Db, runtime: WorkerRuntime): Promise<boolean> {
  const job = getNextProcessableJob(db);
  if (!job) return false;
  if (!runtime.steps[job.state]) return false;
  await runJob(db, job.id, runtime);
  return true;
}

export async function runJob(db: Db, jobId: string, runtime: WorkerRuntime): Promise<void> {
  const dataDir = runtime.dataDir ?? process.env.DATA_DIR ?? path.resolve(process.cwd(), '../../data');
  const log = createLogger(db, jobId, dataDir);
  for (;;) {
    const job = getJob(db, jobId);
    if (!job) return;
    if (job.cancelRequested) {
      if (canTransition(job.state, 'cancelled')) {
        transitionJob(db, jobId, job.state, 'cancelled');
        addJobEvent(db, jobId, 'cancelled', 'Job cancelled.');
        log('cancelled before step');
      }
      return;
    }
    const handler = runtime.steps[job.state];
    if (!handler) return;

    const state = job.state;
    const controller = new AbortController();
    const poll = setInterval(() => {
      try {
        if (getJob(db, jobId)?.cancelRequested) controller.abort();
      } catch {
        // The database may be closing during shutdown; abort is safe either way.
      }
    }, runtime.cancelPollMs ?? 500);

    try {
      log(`step ${state} started`);
      await handler({
        db,
        job,
        dataDir,
        signal: controller.signal,
        log: (line) => log(`[${state}] ${line}`),
      });
      const after = getJob(db, jobId);
      if (!after) return;
      if (after.state === state) {
        throw new Error(`step ${state} did not advance job`);
      }
      log(`step ${state} finished -> ${after.state}`);
    } catch (error) {
      const current = getJob(db, jobId);
      if (!current) return;
      const message = errorMessage(error);
      if (current.cancelRequested || current.state === 'cancelled') {
        if (canTransition(current.state, 'cancelled')) {
          transitionJob(db, jobId, current.state, 'cancelled');
          addJobEvent(db, jobId, 'cancelled', 'Job cancelled.');
          log(`cancelled during ${state}`);
        }
        return;
      }
      if (isProcessingState(current.state)) {
        const failed = transitionJob(db, jobId, current.state, 'failed', {
          error: message,
          errorState: current.state,
        });
        if (!failed) {
          log(`could not mark failed from ${current.state}: ${message}`);
        } else {
          addJobEvent(db, jobId, 'job_failed', `${state} failed: ${message}`);
          log(`step ${state} failed: ${message}`);
        }
      }
      return;
    } finally {
      clearInterval(poll);
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
