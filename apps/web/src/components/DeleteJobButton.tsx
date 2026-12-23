'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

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
      const res = await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' });
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        const message =
          data.message ??
          (data.error === 'job_processing'
            ? 'Cancel the running job first, wait for it to stop, then delete it.'
            : 'Could not delete this job.');
        if (onError) onError(message);
        else window.alert(message);
        return;
      }
      if (redirectTo) {
        router.push(redirectTo);
        router.refresh();
      } else {
        router.refresh();
      }
    } catch {
      const message = 'Could not reach the server.';
      if (onError) onError(message);
      else window.alert(message);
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
