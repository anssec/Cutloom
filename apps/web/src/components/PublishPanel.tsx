'use client';

import { useState } from 'react';
import type { RunAction, VideoVersion } from './jobTypes';

export function PublishPanel({
  latestVideo,
  metadataText,
  busy,
  runAction,
}: {
  latestVideo: VideoVersion;
  metadataText: string;
  busy: boolean;
  runAction: RunAction;
}) {
  const [copied, setCopied] = useState(false);
  const downloadUrl = `${latestVideo.mediaUrl}?download=1`;

  async function copyMetadata() {
    try {
      await navigator.clipboard.writeText(metadataText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <h2 className="mb-2 text-sm font-semibold">Publish</h2>
      <p className="text-xs opacity-70">Automatic uploads to YouTube and Instagram arrive in M3. For now, download the video and copy the metadata.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={downloadUrl}
          className="rounded bg-black px-3 py-2 text-sm font-medium text-white dark:bg-white dark:text-black"
        >
          Download final video
        </a>
        <button
          type="button"
          onClick={() => void copyMetadata()}
          disabled={!metadataText}
          className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
        >
          {copied ? 'Copied' : 'Copy metadata'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction({ action: 'complete' })}
          className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
        >
          Mark complete
        </button>
      </div>
    </section>
  );
}
