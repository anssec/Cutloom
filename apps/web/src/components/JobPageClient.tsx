'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ActivityFeed } from './ActivityFeed';
import { CaptionPanel } from './CaptionPanel';
import { DeleteJobButton } from './DeleteJobButton';
import { MetadataPanel } from './MetadataPanel';
import { PublishPanel } from './PublishPanel';
import { ScriptPanel } from './ScriptPanel';
import { StatusBadge } from './StatusBadge';
import { SubtopicPanel } from './SubtopicPanel';
import { VideoReview } from './VideoReview';
import type { ActionBody, ApiJob, ApiJobDetail } from './jobTypes';
import {
  FORMAT_LABELS,
  MODE_LABELS,
  STATE_LABELS,
  getLatestCaptionVersion,
  getLatestMetadataVersion,
  getLatestScriptVersion,
  getLatestSubtopicIdeas,
  getVideoVersions,
  isProcessing,
  metadataSummary,
} from './jobTypes';

const VIDEO_DONE_STATES: readonly string[] = [
  'generating_metadata',
  'awaiting_metadata_review',
  'awaiting_upload_approval',
  'uploading',
  'completed',
];
const METADATA_DONE_STATES: readonly string[] = ['awaiting_upload_approval', 'uploading', 'completed'];

function humanizeError(code: string | undefined): string | null {
  if (code === 'invalid_state') return 'The job changed since the page loaded. Refresh and try again.';
  if (code === 'invalid_input') return 'That input was not valid.';
  if (code === 'not_found') return 'This job no longer exists.';
  return null;
}

export function JobPageClient({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [detail, setDetail] = useState<ApiJobDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      if (res.status === 404) {
        setLoadError('Job not found.');
        return;
      }
      if (!res.ok) {
        setLoadError('Could not load this job.');
        return;
      }
      setLoadError(null);
      setDetail((await res.json()) as ApiJobDetail);
    } catch {
      setLoadError('Could not reach the server.');
    }
  }, [jobId, router]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  const state = detail?.job.state;
  useEffect(() => {
    if (!state) return;
    if (state === 'completed' || state === 'cancelled' || state === 'failed') return;
    // `awaiting_*` states only change when the owner acts in the UI, which
    // refetches explicitly — polling them forever just burns requests.
    if (state.startsWith('awaiting_')) return;
    const timer = setInterval(() => {
      void fetchDetail();
    }, 2000);
    return () => clearInterval(timer);
  }, [state, fetchDetail]);

  const runAction = useCallback(
    async (body: ActionBody): Promise<boolean> => {
      setBusy(true);
      setActionError(null);
      try {
        const res = await fetch(`/api/jobs/${jobId}/actions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.status === 401) {
          router.push('/login');
          return false;
        }
        const data = (await res.json().catch(() => ({}))) as { job?: ApiJob; error?: string; message?: string };
        if (!res.ok) {
          setActionError(data.message ?? humanizeError(data.error) ?? 'The action failed.');
          return false;
        }
        if (data.job) setDetail((prev) => (prev ? { ...prev, job: data.job! } : prev));
        await fetchDetail();
        return true;
      } catch {
        setActionError('Could not reach the server.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [jobId, router, fetchDetail],
  );

  if (!detail) {
    return (
      <div className="space-y-3">
        {loadError ? (
          <p className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">{loadError}</p>
        ) : (
          <p className="text-sm opacity-70">Loading job…</p>
        )}
      </div>
    );
  }

  const { job, events, feedback } = detail;
  const subtopics = getLatestSubtopicIdeas(detail);
  const latestScript = getLatestScriptVersion(detail);
  const captions = getLatestCaptionVersion(detail);
  const captionEditableStates = ['planning', 'preparing_assets', 'rendering', 'awaiting_video_review'];
  const videoVersions = getVideoVersions(detail);
  const latestVideo =
    videoVersions.find((version) => version.number === job.selectedVideoVersion) ?? videoVersions[0] ?? null;
  const youtubeVersion = getLatestMetadataVersion(detail, 'youtube');
  const instagramVersion = getLatestMetadataVersion(detail, 'instagram');
  const metadata = metadataSummary(detail);
  const processing = isProcessing(job.state);
  const terminal = job.state === 'completed' || job.state === 'cancelled' || job.state === 'failed';

  const scriptDoneStates = [
    'awaiting_script_approval',
    'preparing_assets',
    'rendering',
    'awaiting_video_review',
    ...VIDEO_DONE_STATES,
  ];
  const steps = [
    ...(job.mode === 'topic'
      ? [
          {
            label: 'Script',
            done: scriptDoneStates.includes(job.state),
            active: ['researching', 'awaiting_subtopic', 'planning', 'awaiting_script_approval'].includes(job.state),
          },
        ]
      : []),
    {
      label: 'Video',
      done: VIDEO_DONE_STATES.includes(job.state),
      active: job.state === 'awaiting_video_review' || processing,
    },
    {
      label: 'Title & description',
      done: METADATA_DONE_STATES.includes(job.state),
      active: job.state === 'awaiting_metadata_review',
    },
    {
      label: 'Publish',
      done: job.state === 'completed',
      active: job.state === 'awaiting_upload_approval',
    },
  ];

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl font-semibold">
          Job <span className="font-mono text-base">{job.id.slice(0, 8)}</span>
        </h1>
        <span className="text-sm opacity-70">{MODE_LABELS[job.mode] ?? job.mode}</span>
        <span className="text-sm opacity-70">{FORMAT_LABELS[job.format] ?? job.format}</span>
        <StatusBadge state={job.state} />
        <div className="ml-auto flex items-center gap-2">
          {!terminal && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction({ action: 'cancel' })}
              className="rounded border border-black/15 px-2 py-1 text-xs hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:hover:bg-white/10"
            >
              {job.cancelRequested ? 'Cancelling...' : 'Cancel job'}
            </button>
          )}
          {(!processing || detail?.workerAlive === false) && (
            <DeleteJobButton jobId={job.id} redirectTo="/" onError={setActionError} />
          )}
        </div>
      </header>

      <ol className="flex flex-wrap gap-2 text-xs">
        {steps.map((step, index) => (
          <li
            key={step.label}
            className={`rounded-full border px-3 py-1 ${step.active ? 'border-black font-medium dark:border-white' : 'border-black/15 opacity-70 dark:border-white/15'}`}
          >
            {index + 1}. {step.label}
            {step.done ? ' ✓' : ''}
          </li>
        ))}
      </ol>

      {processing && (
        <p className="flex items-center gap-2 rounded border border-black/10 p-3 text-sm dark:border-white/10">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-black/20 border-t-black dark:border-white/20 dark:border-t-white" />
          {STATE_LABELS[job.state] ?? job.state}… This page updates by itself.
        </p>
      )}

      {job.state === 'failed' && (
        <div className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm">
          <p className="font-medium text-red-700 dark:text-red-300">The job failed.</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-red-700/90 dark:text-red-300/90">{job.error ?? 'Unknown error'}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction({ action: 'retry' })}
            className="mt-3 rounded bg-black px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {busy ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {job.state === 'cancelled' && (
        <p className="rounded border border-black/10 p-3 text-sm dark:border-white/10">This job was cancelled.</p>
      )}

      {actionError && (
        <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {actionError}
        </p>
      )}
      {loadError && (
        <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {loadError}
        </p>
      )}

      {job.state === 'awaiting_subtopic' && subtopics.length > 0 && (
        <SubtopicPanel subtopics={subtopics} busy={busy} runAction={runAction} />
      )}

      {job.state === 'awaiting_script_approval' && latestScript && (
        <ScriptPanel
          versionId={latestScript.version.id}
          script={latestScript.script}
          busy={busy}
          runAction={runAction}
        />
      )}

      {captions && captionEditableStates.includes(job.state) && (
        <CaptionPanel
          versionId={captions.versionId}
          track={captions.track}
          canEdit={!terminal && !job.cancelRequested}
          rerenderOnSave={job.state === 'awaiting_video_review'}
          busy={busy}
          runAction={runAction}
        />
      )}

      {latestVideo && (
        <VideoReview
          versions={videoVersions}
          selectedNumber={job.selectedVideoVersion}
          canReview={job.state === 'awaiting_video_review'}
          busy={busy}
          runAction={runAction}
        />
      )}

      {job.state === 'awaiting_metadata_review' && (youtubeVersion || instagramVersion) && (
        <MetadataPanel
          youtubeVersion={youtubeVersion}
          instagramVersion={instagramVersion}
          busy={busy}
          runAction={runAction}
        />
      )}

      {job.state === 'awaiting_upload_approval' && latestVideo && (
        <PublishPanel latestVideo={latestVideo} metadataText={metadata} busy={busy} runAction={runAction} />
      )}

      {job.state === 'completed' && latestVideo && (
        <section className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4">
          <h2 className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">Completed</h2>
          <p className="mt-1 text-sm">The video and metadata are ready. Download the video below.</p>
          <div className="mt-3">
            <a
              href={`${latestVideo.mediaUrl}?download=1`}
              className="inline-block rounded bg-black px-3 py-2 text-sm font-medium text-white dark:bg-white dark:text-black"
            >
              Download final video
            </a>
          </div>
        </section>
      )}

      <ActivityFeed events={events} feedback={feedback} />

      {detail.versions.length === 0 && !processing && !terminal && job.state !== 'failed' && (
        <p className="text-sm opacity-70">No versions yet.</p>
      )}
    </div>
  );
}
