import type { JobState } from '@video-workflow/core/domain';
import { PROCESSING_STATES, STATE_LABELS } from './jobTypes';

function colorFor(state: JobState): string {
  if (state === 'completed') return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  if (state === 'failed') return 'bg-red-500/15 text-red-700 dark:text-red-300';
  if (state === 'cancelled') return 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300';
  if (PROCESSING_STATES.includes(state)) return 'bg-blue-500/15 text-blue-700 dark:text-blue-300';
  return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
}

export function StatusBadge({ state }: { state: JobState }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${colorFor(state)}`}>
      {STATE_LABELS[state] ?? state}
    </span>
  );
}
