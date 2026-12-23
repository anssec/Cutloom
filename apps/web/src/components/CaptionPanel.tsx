'use client';

import { useEffect, useRef, useState } from 'react';
import type { CaptionCue, CaptionTrack, RunAction } from './jobTypes';

function formatTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const secs = Math.floor(total % 60);
  const tenths = Math.floor((total - Math.floor(total)) * 10);
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function CaptionPanel({
  versionId,
  track,
  canEdit,
  rerenderOnSave,
  busy,
  runAction,
}: {
  versionId: number;
  track: CaptionTrack;
  canEdit: boolean;
  rerenderOnSave: boolean;
  busy: boolean;
  runAction: RunAction;
}) {
  const [cues, setCues] = useState<CaptionCue[]>(track.cues);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const syncedVersion = useRef<number | null>(null);

  useEffect(() => {
    // The job page polls every couple of seconds. Only reset the editor when the
    // caption version actually changes, otherwise typing gets wiped mid-edit.
    if (syncedVersion.current === versionId) return;
    syncedVersion.current = versionId;
    setCues(track.cues);
    setDirty(false);
  }, [versionId, track]);

  function updateCue(index: number, text: string) {
    setCues((prev) => prev.map((cue, i) => (i === index ? { ...cue, text } : cue)));
    setDirty(true);
    setNotice(null);
    setError(null);
  }

  async function save() {
    const normalized = cues.map((cue) => ({ ...cue, text: cue.text.trim().replace(/\s+/g, ' ') }));
    if (normalized.some((cue) => cue.text.length === 0)) {
      setError('Every caption line needs some text. Fill in the empty line before saving.');
      return;
    }
    if (normalized.some((cue) => cue.endSec <= cue.startSec)) {
      setError('Every caption line must end after it starts.');
      return;
    }
    setError(null);
    const saved = await runAction({
      action: 'save_captions',
      captions: {
        ...(track.language ? { language: track.language } : {}),
        cues: normalized,
      },
    });
    if (saved) {
      setDirty(false);
      setNotice(
        rerenderOnSave
          ? 'Captions saved. The video is being re-rendered with the corrected spellings.'
          : 'Captions saved. The next render will use these spellings.',
      );
    }
  }

  return (
    <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Edit captions</h2>
          <p className="mt-1 text-xs opacity-70">
            Click any line below and type the corrected spelling directly, then press Save once. Timing and the
            voiceover stay the same.
            {rerenderOnSave
              ? ' Saving re-renders the video automatically.'
              : ' If a render is already running, it will render again with your new captions.'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {dirty && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
              Unsaved changes
            </span>
          )}
          <span className="rounded-full border border-black/15 px-2 py-0.5 text-[11px] opacity-70 dark:border-white/15">
            {cues.length} lines
          </span>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-2 rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </p>
      )}

      <div className="mt-3 max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
        {cues.map((cue, index) => (
          <label key={`${versionId}-${index}`} className="flex items-center gap-2">
            <span className="w-24 shrink-0 font-mono text-[10px] opacity-55">
              {formatTime(cue.startSec)}-{formatTime(cue.endSec)}
            </span>
            <input
              value={cue.text}
              onChange={(event) => updateCue(index, event.target.value)}
              aria-label={`Caption line ${index + 1}`}
              maxLength={240}
              disabled={!canEdit}
              className="w-full rounded border border-black/20 bg-black/[0.03] px-2.5 py-1.5 text-sm outline-none focus:border-black/60 focus:bg-transparent disabled:opacity-60 dark:border-white/20 dark:bg-white/[0.06] dark:focus:border-white/60"
            />
          </label>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || !canEdit || !dirty}
          onClick={() => void save()}
          className="rounded bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {busy ? 'Saving...' : rerenderOnSave ? 'Save & re-render video' : 'Save corrected captions'}
        </button>
        <span className="text-xs opacity-60">Only the displayed words change, never the timing.</span>
      </div>
    </section>
  );
}
