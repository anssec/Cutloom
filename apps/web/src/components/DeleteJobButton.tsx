'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type DeleteResponse = { error?: string; message?: string; warnings?: string[] };

export function DeleteJobButton({
  jobId,
  label = 'Delete permanently',
  redirectTo,
  onError,
}: {
  jobId: string;
  label?: string;
  redirectTo?: string;
  onError?: (message: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  function report(message: string) {
    if (onError) onError(message);
    else window.alert(message);
  }

  async function send(force: boolean): Promise<{ res: Response; data: DeleteResponse } | null> {
    try {
      const res = await fetch(`/api/jobs/${jobId}${force ? '?force=1' : ''}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as DeleteResponse;
      return { res, data };
    } catch {
      return null;
    }
  }

  async function onDelete() {
    if (
      !window.confirm(
        'Delete this job permanently? This removes its videos, files and history and cannot be undone.',
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      let attempt = await send(false);
      if (!attempt) {
        report('Could not reach the server.');
        return;
      }
      if (attempt.res.status === 401) {
        router.push('/login');
        return;
      }
      if (attempt.res.status === 409 && attempt.data.error === 'job_processing') {
        // The job is still marked as processing. If the worker is alive the API refuses the
        // force path; if it is dead the user can clear the stuck job here.
        const confirmed = window.confirm(
          'This job is still marked as running. The worker appears to be inactive, so it can be deleted anyway. Delete it?',
        );
        if (!confirmed) return;
        attempt = await send(true);
        if (!attempt) {
          report('Could not reach the server.');
          return;
        }
        if (attempt.res.status === 401) {
          router.push('/login');
          return;
        }
      }
      if (!attempt.res.ok) {
        report(attempt.data.message ?? 'Could not delete this job.');
        return;
      }
      const warnings = attempt.data.warnings ?? [];
      if (redirectTo) {
        router.push(redirectTo);
        router.refresh();
      } else {
        router.refresh();
      }
      if (warnings.length > 0) {
        report(`The job was deleted, but some leftover files could not be removed (${warnings.join(', ')}).`);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void onDelete()}
      disabled={busy}
      className="rounded border border-red-500/40 px-2 py-1 text-xs text-red-700 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-300"
    >
      {busy ? 'Deleting...' : label}
    </button>
  );
}
