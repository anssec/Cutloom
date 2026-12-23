'use client';

import { useEffect, useState } from 'react';
import type { RunAction, VideoVersion } from './jobTypes';

export function VideoReview({
  versions,
  selectedNumber,
  canReview,
  busy,
  runAction,
}: {
  versions: VideoVersion[];
  selectedNumber?: number | null;
  canReview: boolean;
  busy: boolean;
  runAction: RunAction;
}) {
  const initial =
    versions.find((version) => version.number === selectedNumber) ??
    versions.find((version) => version.number === Math.max(...versions.map((v) => v.number))) ??
    versions[0];
  const [selectedId, setSelectedId] = useState<number | null>(initial?.id ?? null);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (selectedId !== null && versions.some((version) => version.id === selectedId)) return;
    setSelectedId(initial?.id ?? null);
  }, [versions, selectedId, initial]);
  const selected = versions.find((version) => version.id === selectedId) ?? versions[0];
  if (!selected) return null;

  const disabled = busy || !canReview;

  return (
    <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Video</h2>
        <div className="ml-auto flex gap-1">
          {versions.map((version) => (
            <button
              key={version.id}
              type="button"
              onClick={() => setSelectedId(version.id)}
              className={`rounded border px-2 py-1 text-xs ${selected.id === version.id ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black' : 'border-black/15 dark:border-white/15'}`}
            >
              v{version.number}
            </button>
          ))}
        </div>
      </div>
      <video key={selected.id} controls preload="metadata" src={selected.mediaUrl} className="max-h-[70vh] w-full rounded bg-black" />
      <div className="mt-2 space-y-1 text-xs">
        <p className="opacity-70">
          Clip {selected.number}
          {selected.score !== undefined ? ` - score ${selected.score}` : ''}
          {selected.durationSec !== undefined ? ` - ${Math.round(selected.durationSec)}s` : ''}
        </p>
        {selected.title && <p className="font-medium">{selected.title}</p>}
        {selected.hookText && <p className="opacity-80">Hook: {selected.hookText}</p>}
        {selected.reason && <p className="opacity-70">Why: {selected.reason}</p>}
      </div>

      {canReview ? (
        <div className="mt-4 space-y-3">
          <textarea
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            rows={3}
            placeholder="What should change? (for Request changes)"
            className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-black/40 dark:border-white/15"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void runAction({ action: 'approve_video', clipNumber: selected.number })}
              className="rounded bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={disabled || !feedback.trim()}
              onClick={() => void runAction({ action: 'request_video_changes', feedback })}
              className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
            >
              Request changes
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void runAction({ action: 'regenerate_video', ...(feedback.trim() ? { feedback } : {}) })}
              className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
            >
              Regenerate
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Render again with the current script, voiceover, plan and captions"
              onClick={() => void runAction({ action: 'rerender_video' })}
              className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
            >
              Re-render
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs opacity-70">Review actions appear when the video is ready for review.</p>
      )}
    </section>
  );
}
