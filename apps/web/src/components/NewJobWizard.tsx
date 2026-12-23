'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TARGET_DURATION, type JobFormat } from '@video-workflow/core/domain';
import { uploadFile } from '@/lib/upload';

type Mode = 'url' | 'upload' | 'topic';

const labelForFormat: Record<JobFormat, string> = {
  short: 'Short (9:16)',
  long: 'Long (16:9)',
};

export function NewJobWizard() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('url');
  const [format, setFormat] = useState<JobFormat>('short');
  const [duration, setDuration] = useState<number>(TARGET_DURATION.short.default);
  const [url, setUrl] = useState('');
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [visualStyle, setVisualStyle] = useState<'stock' | 'animated'>('stock');
  const [animatedStyle, setAnimatedStyle] = useState<
    'auto' | 'data-poster' | 'tech-blueprint' | 'clean-vector' | 'editorial-news' | 'kinetic-shorts'
  >('auto');
  const [proofread, setProofread] = useState(true);
  const [tighten, setTighten] = useState(true);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const limits = TARGET_DURATION[format];

  function changeFormat(next: JobFormat) {
    setFormat(next);
    setDuration(TARGET_DURATION[next].default);
  }

  function selectMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let input:
        | { url: string; tighten?: boolean }
        | { uploadId: string; tighten?: boolean }
        | {
            topic: string;
            language?: 'en' | 'hi';
            visualStyle?: 'stock' | 'animated';
            animatedStyle?:
              | 'auto'
              | 'data-poster'
              | 'tech-blueprint'
              | 'clean-vector'
              | 'editorial-news'
              | 'kinetic-shorts';
            proofread?: boolean;
          };
      if (mode === 'url') {
        if (!url.trim()) throw new Error('Enter a video URL.');
        if (!rightsConfirmed) throw new Error('Please confirm you own the content or have permission to use it.');
        input = { url: url.trim(), tighten };
      } else if (mode === 'topic') {
        if (topic.trim().length < 3) throw new Error('Enter a topic of at least 3 characters.');
        input = {
          topic: topic.trim(),
          language,
          visualStyle,
          proofread,
          ...(visualStyle === 'animated' ? { animatedStyle } : {}),
        };
      } else {
        if (!file) throw new Error('Choose a video file to upload.');
        setProgress(0);
        const uploaded = await uploadFile(file, (p) => setProgress(p.total ? p.loaded / p.total : 0));
        input = { uploadId: uploaded.uploadId, tighten };
      }
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode, format, targetDurationSec: duration, input }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        job?: { id: string };
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.job) throw new Error(data.message ?? data.error ?? 'Could not create the job.');
      router.push(`/jobs/${data.job.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">New video</h1>
      <p className="mt-1 text-sm opacity-70">Pick where the video comes from and how long it should be.</p>

      <form onSubmit={submit} className="mt-5 space-y-6">
        <section>
          <h2 className="mb-2 text-sm font-medium">Source</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => selectMode('url')}
              className={`rounded-lg border p-3 text-left text-sm ${mode === 'url' ? 'border-black bg-black/5 dark:border-white dark:bg-white/10' : 'border-black/15 dark:border-white/15'}`}
            >
              <span className="block font-medium">Edit from a link</span>
              <span className="mt-1 block opacity-70">Paste a video URL</span>
            </button>
            <button
              type="button"
              onClick={() => selectMode('upload')}
              className={`rounded-lg border p-3 text-left text-sm ${mode === 'upload' ? 'border-black bg-black/5 dark:border-white dark:bg-white/10' : 'border-black/15 dark:border-white/15'}`}
            >
              <span className="block font-medium">Upload a video</span>
              <span className="mt-1 block opacity-70">Use a file from this device</span>
            </button>
            <button
              type="button"
              onClick={() => selectMode('topic')}
              className={`rounded-lg border p-3 text-left text-sm ${mode === 'topic' ? 'border-black bg-black/5 dark:border-white dark:bg-white/10' : 'border-black/15 dark:border-white/15'}`}
            >
              <span className="block font-medium">From a topic</span>
              <span className="mt-1 block opacity-70">AI finds trending ideas and writes the video</span>
            </button>
          </div>
        </section>

        {mode === 'topic' ? (
          <section className="space-y-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Topic</span>
              <input
                type="text"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder="e.g. free AI tools for creators"
                maxLength={300}
                className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <h2 className="mb-2 text-sm font-medium">Voice and language</h2>
                <div className="flex gap-2">
                  {(
                    [
                      { value: 'en', label: 'English' },
                      { value: 'hi', label: 'Hinglish (Hindi voice)' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setLanguage(option.value)}
                      className={`flex-1 rounded border px-3 py-2 text-xs ${language === option.value ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black' : 'border-black/15 dark:border-white/15'}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <h2 className="mb-2 text-sm font-medium">Visual style</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      value: 'stock',
                      label: 'Stock photos',
                      hint: 'Real photos matched to each scene (default)',
                    },
                    {
                      value: 'animated',
                      label: 'Animated explainer (beta)',
                      hint: 'Code-drawn data graphics, numbers and bars',
                    },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setVisualStyle(option.value)}
                    className={`rounded border p-3 text-left text-sm ${visualStyle === option.value ? 'border-black bg-black/5 dark:border-white dark:bg-white/10' : 'border-black/15 dark:border-white/15'}`}
                  >
                    <span className="block font-medium">{option.label}</span>
                    <span className="mt-1 block text-xs opacity-70">{option.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            {visualStyle === 'animated' ? (
              <div>
                <h2 className="mb-2 text-sm font-medium">Animation style</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      { value: 'auto', label: 'Auto', hint: 'Pick the best style from the topic' },
                      { value: 'data-poster', label: 'Data Poster', hint: 'Finance and business: ink, gold, big numbers' },
                      { value: 'tech-blueprint', label: 'Tech Blueprint', hint: 'AI and tech: cyan blueprint grid' },
                      { value: 'clean-vector', label: 'Clean Vector', hint: 'Science and explainers: light flat colours' },
                      { value: 'editorial-news', label: 'Editorial News', hint: 'News and maps: paper, halftone, red' },
                      { value: 'kinetic-shorts', label: 'Kinetic Shorts', hint: 'High-energy neon type for short-form' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setAnimatedStyle(option.value)}
                      className={`rounded border p-3 text-left text-sm ${animatedStyle === option.value ? 'border-black bg-black/5 dark:border-white dark:bg-white/10' : 'border-black/15 dark:border-white/15'}`}
                    >
                      <span className="block font-medium">{option.label}</span>
                      <span className="mt-1 block text-xs opacity-70">{option.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={proofread}
                onChange={(event) => setProofread(event.target.checked)}
                className="mt-1"
              />
              <span>
                Proofread script before review
                <span className="mt-1 block text-xs opacity-70">
                  Checks spelling, grammar and the whole meaning, then shows a summary and the fixes for you to review.
                </span>
              </span>
            </label>
            <p className="text-xs opacity-70">
              The AI searches the web for current trends, suggests multiple subtopics, then writes a script for you to
              approve. English videos use your English voice clone. Hinglish videos use Hindi narration with your Hindi
              voice clone, and captions are shown in Latin-script Hinglish.
            </p>
          </section>
        ) : mode === 'url' ? (
          <section className="space-y-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Video URL</span>
              <input
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://www.youtube.com/watch?v=…"
                className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
              />
            </label>
            <p className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
              Only use content you own or have permission to edit and repost. Reusing someone else&apos;s video can lead to
              copyright strikes or demonetisation.
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={rightsConfirmed}
                onChange={(event) => setRightsConfirmed(event.target.checked)}
                className="mt-1"
              />
              <span>I own this content or have permission to use it.</span>
            </label>
          </section>
        ) : (
          <section className="space-y-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Video file</span>
              <input
                type="file"
                accept="video/*,.mkv,.mov,.webm,.m4v,.avi"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="block w-full text-sm"
              />
            </label>
            {file && (
              <p className="text-xs opacity-70">
                {file.name} - {(file.size / (1024 * 1024)).toFixed(1)} MB
              </p>
            )}
            {progress !== null && (
              <div className="h-2 w-full overflow-hidden rounded bg-black/10 dark:bg-white/10">
                <div className="h-full bg-black transition-all dark:bg-white" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            )}
          </section>
        )}

        {mode !== 'topic' && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={tighten}
              onChange={(event) => setTighten(event.target.checked)}
              className="mt-1"
            />
            <span>
              Tighten the edit
              <span className="mt-1 block text-xs opacity-70">
                Cut long pauses and isolated filler words (um, uh) inside each chosen clip. The speaker&apos;s words are
                not changed.
              </span>
            </span>
          </label>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="mb-2 text-sm font-medium">Format</h2>
            <div className="flex gap-2">
              {(['short', 'long'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => changeFormat(value)}
                  className={`flex-1 rounded border px-3 py-2 text-sm ${format === value ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black' : 'border-black/15 dark:border-white/15'}`}
                >
                  {labelForFormat[value]}
                </button>
              ))}
            </div>
          </div>
          <label className="block text-sm">
            <span className="mb-2 block font-medium">Target length: {duration}s</span>
            <input
              type="range"
              min={limits.min}
              max={limits.max}
              step={format === 'short' ? 5 : 30}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
              className="w-full"
            />
            <span className="mt-1 block text-xs opacity-70">
              {limits.min}s - {limits.max}s
            </span>
          </label>
        </section>

        {error && (
          <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {busy ? (mode === 'upload' && progress !== null ? 'Uploading…' : 'Starting…') : 'Start job'}
        </button>
      </form>
    </div>
  );
}
