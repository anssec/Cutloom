import { addUsage, getJob, updateJob, type Db } from '@video-workflow/core/db';

export function recordLlmUsage(
  db: Db,
  jobId: string,
  task: string,
  usage: { promptTokens: number; completionTokens: number },
  meta?: { provider?: string; model?: string },
): void {
  const units = usage.promptTokens + usage.completionTokens;
  addUsage(db, {
    jobId,
    task,
    provider: meta?.provider ?? 'deepseek',
    model: meta?.model ?? process.env.DEEPSEEK_MODEL ?? 'deepseek-chat',
    units,
  });
  const job = getJob(db, jobId);
  if (job) updateJob(db, jobId, { tokenUsage: job.tokenUsage + units });
}
