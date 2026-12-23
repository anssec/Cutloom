'use client';

import { useEffect, useState } from 'react';
import type { ApiVersion, RunAction } from './jobTypes';
import { asInstagramMetadata, asYoutubeMetadata } from './jobTypes';

export function MetadataPanel({
  youtubeVersion,
  instagramVersion,
  busy,
  runAction,
}: {
  youtubeVersion: ApiVersion | null;
  instagramVersion: ApiVersion | null;
  busy: boolean;
  runAction: RunAction;
}) {
  const initialYoutube = asYoutubeMetadata(youtubeVersion?.payload);
  const initialInstagram = asInstagramMetadata(instagramVersion?.payload);
  const [ytTitle, setYtTitle] = useState(initialYoutube?.title ?? '');
  const [ytDescription, setYtDescription] = useState(initialYoutube?.description ?? '');
  const [ytTags, setYtTags] = useState((initialYoutube?.tags ?? []).join(', '));
  const [igCaption, setIgCaption] = useState(initialInstagram?.caption ?? '');
  const [igHashtags, setIgHashtags] = useState((initialInstagram?.hashtags ?? []).join(' '));
  const [feedback, setFeedback] = useState('');

  const [ytVersionId, setYtVersionId] = useState(youtubeVersion?.id ?? null);
  const [igVersionId, setIgVersionId] = useState(instagramVersion?.id ?? null);

  useEffect(() => {
    const incoming = youtubeVersion?.id ?? null;
    if (incoming === ytVersionId) return;
    setYtVersionId(incoming);
    const yt = asYoutubeMetadata(youtubeVersion?.payload);
    if (yt) {
      setYtTitle(yt.title);
      setYtDescription(yt.description);
      setYtTags(yt.tags.join(', '));
    }
  }, [youtubeVersion, ytVersionId]);

  useEffect(() => {
    const incoming = instagramVersion?.id ?? null;
    if (incoming === igVersionId) return;
    setIgVersionId(incoming);
    const ig = asInstagramMetadata(instagramVersion?.payload);
    if (ig) {
      setIgCaption(ig.caption);
      setIgHashtags(ig.hashtags.join(' '));
    }
  }, [instagramVersion, igVersionId]);

  async function saveYoutube(): Promise<boolean> {
    return runAction({
      action: 'save_metadata',
      platform: 'youtube',
      metadata: {
        title: ytTitle,
        description: ytDescription,
        tags: ytTags.split(',').map((tag) => tag.trim()).filter(Boolean),
      },
    });
  }

  async function saveInstagram(): Promise<boolean> {
    const hashtags = igHashtags
      .split(/[\s,]+/)
      .map((tag) => tag.trim())
      .filter(Boolean)
      .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`));
    return runAction({
      action: 'save_metadata',
      platform: 'instagram',
      metadata: { caption: igCaption, hashtags },
    });
  }

  async function approveAll() {
    const ytInitial = asYoutubeMetadata(youtubeVersion?.payload);
    const ytDirty =
      ytInitial !== null &&
      (ytTitle !== ytInitial.title ||
        ytDescription !== ytInitial.description ||
        ytTags.split(',').map((tag) => tag.trim()).filter(Boolean).join(',') !== ytInitial.tags.join(','));
    if (ytDirty && !(await saveYoutube())) return;
    const igInitial = asInstagramMetadata(instagramVersion?.payload);
    const igCurrent = igHashtags
      .split(/[\s,]+/)
      .map((tag) => tag.trim())
      .filter(Boolean)
      .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
      .join(' ');
    const igDirty =
      igInitial !== null && (igCaption !== igInitial.caption || igCurrent !== igInitial.hashtags.join(' '));
    if (igDirty && !(await saveInstagram())) return;
    await runAction({ action: 'approve_metadata' });
  }

  return (
    <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <h2 className="mb-3 text-sm font-semibold">Title &amp; description</h2>

      {youtubeVersion ? (
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide opacity-70">YouTube</h3>
          <label className="block text-sm">
            <span className="mb-1 block">Title</span>
            <input
              value={ytTitle}
              onChange={(event) => setYtTitle(event.target.value)}
              maxLength={100}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">Description</span>
            <textarea
              value={ytDescription}
              onChange={(event) => setYtDescription(event.target.value)}
              rows={6}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">Tags (comma separated)</span>
            <input
              value={ytTags}
              onChange={(event) => setYtTags(event.target.value)}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveYoutube()}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
          >
            Save edits
          </button>
        </div>
      ) : null}

      {instagramVersion ? (
        <div className="mt-5 space-y-3 border-t border-black/10 pt-4 dark:border-white/10">
          <h3 className="text-xs font-semibold uppercase tracking-wide opacity-70">Instagram</h3>
          <label className="block text-sm">
            <span className="mb-1 block">Caption</span>
            <textarea
              value={igCaption}
              onChange={(event) => setIgCaption(event.target.value)}
              rows={6}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">Hashtags (space or comma separated)</span>
            <input
              value={igHashtags}
              onChange={(event) => setIgHashtags(event.target.value)}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveInstagram()}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
          >
            Save edits
          </button>
        </div>
      ) : null}

      <div className="mt-5 space-y-3 border-t border-black/10 pt-4 dark:border-white/10">
        <textarea
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
          rows={2}
          placeholder="Feedback for the title/description (for Request changes)"
          className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-black/40 dark:border-white/15"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void approveAll()}
            className="rounded bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            Approve
          </button>
          <button
            type="button"
            disabled={busy || !feedback.trim()}
            onClick={() => void runAction({ action: 'request_metadata_changes', feedback })}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
          >
            Request changes
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction({ action: 'regenerate_metadata', ...(feedback.trim() ? { feedback } : {}) })}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
          >
            Generate again
          </button>
        </div>
      </div>
    </section>
  );
}
