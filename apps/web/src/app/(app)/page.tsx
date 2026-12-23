import Link from 'next/link';
import { isWorkerAlive, listJobs } from '@video-workflow/core/db';
import { isProcessingState } from '@video-workflow/core/domain';
import { DeleteJobButton } from '@/components/DeleteJobButton';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

const modeLabel: Record<string, string> = { url: 'Link', upload: 'Uploaded', topic: 'Topic' };
const formatLabel: Record<string, string> = { short: 'Short 9:16', long: 'Long 16:9' };

export default function DashboardPage() {
  const db = getDb();
  const jobs = listJobs(db);
  // A job stuck in a processing state (worker crashed) must still be removable here.
  const workerAlive = isWorkerAlive(db);
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link
          href="/jobs/new"
          className="rounded bg-black px-3 py-2 text-sm font-medium text-white dark:bg-white dark:text-black"
        >
          + New video
        </Link>
      </div>
      {jobs.length === 0 ? (
        <p className="mt-6 text-sm opacity-70">No jobs yet. Start one with “New video”.</p>
      ) : (
        <ul className="mt-5 divide-y divide-black/10 rounded-lg border border-black/10 dark:divide-white/10 dark:border-white/10">
          {jobs.map((job) => (
            <li key={job.id} className="flex items-center gap-2 px-4 py-3 text-sm hover:bg-black/5 dark:hover:bg-white/5">
              <Link href={`/jobs/${job.id}`} className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-xs opacity-60">{job.id.slice(0, 8)}</span>
                <span>{modeLabel[job.mode] ?? job.mode}</span>
                <span className="opacity-70">{formatLabel[job.format] ?? job.format}</span>
                <span className="rounded bg-black/10 px-2 py-0.5 text-xs dark:bg-white/10">{job.state}</span>
                <span className="ml-auto text-xs opacity-60">{new Date(job.createdAt).toLocaleString()}</span>
              </Link>
              {(!isProcessingState(job.state) || !workerAlive) && (
                <DeleteJobButton jobId={job.id} label="Delete" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
