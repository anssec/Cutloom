'use client';

import { useEffect, useState } from 'react';
import type { RunAction, TopicScript, TopicScriptScene } from './jobTypes';

export function ScriptPanel({
  versionId,
  script,
  busy,
  runAction,
}: {
  versionId: number;
  script: TopicScript;
  busy: boolean;
  runAction: RunAction;
}) {
  const [title, setTitle] = useState(script.title);
  const [hook, setHook] = useState(script.hook);
  const [scenes, setScenes] = useState<TopicScriptScene[]>(script.scenes);
  const [cta, setCta] = useState(script.cta);
  const [titleOptions, setTitleOptions] = useState(script.titleOptions.join('\n'));
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(script.title);
    setHook(script.hook);
    setScenes(script.scenes);
    setCta(script.cta);
    setTitleOptions(script.titleOptions.join('\n'));
    setFeedback('');
    setError(null);
  }, [versionId, script]);

  function currentScript(): TopicScript {
    return {
      title: title.trim(),
      hook: hook.trim(),
      scenes: scenes.map((scene) => {
        const statValue = scene.stat?.value.trim() ?? '';
        const statLabel = scene.stat?.label.trim() ?? '';
        return {
          narration: scene.narration.trim(),
          onScreenText: scene.onScreenText.trim(),
          keyPoints: (scene.keyPoints ?? [])
            .map((point) => point.trim())
            .filter(Boolean)
            .slice(0, 4),
          ...(statValue && statLabel ? { stat: { value: statValue, label: statLabel } } : {}),
          ...(scene.stockQuery !== undefined ? { stockQuery: scene.stockQuery } : {}),
          ...(scene.visualPrompt !== undefined ? { visualPrompt: scene.visualPrompt } : {}),
        };
      }),
      cta: cta.trim(),
      titleOptions: titleOptions
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    };
  }

  function validate(script: TopicScript): string | null {
    if (!script.title) return 'Title is required.';
    if (!script.hook) return 'Hook is required.';
    if (script.scenes.length === 0) return 'At least one scene is required.';
    if (script.scenes.some((scene) => !scene.narration)) return 'Every scene needs narration.';
    return null;
  }

  async function save() {
    const script = currentScript();
    const problem = validate(script);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    await runAction({ action: 'save_script', script });
  }

  async function approve() {
    const script = currentScript();
    const problem = validate(script);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    const saved = await runAction({ action: 'save_script', script });
    if (saved) await runAction({ action: 'approve_script' });
  }

  async function requestChanges() {
    if (!feedback.trim()) {
      setError('Describe the changes you want first.');
      return;
    }
    setError(null);
    await runAction({ action: 'request_script_changes', feedback: feedback.trim() });
  }

  function updateScene(index: number, patch: Partial<TopicScriptScene>) {
    setScenes((prev) => prev.map((scene, i) => (i === index ? { ...scene, ...patch } : scene)));
  }

  return (
    <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <h2 className="text-sm font-semibold">Script review</h2>
      <p className="mt-1 text-xs opacity-70">
        Edit anything, then approve to generate the voiceover with your cloned voice and render the video.
      </p>
      {script.review ? (
        <div className="mt-3 rounded border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
          <p className="font-medium">Proofread and meaning check</p>
          <p className="mt-1 opacity-85">{script.review.summary}</p>
          {script.review.corrections.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-4 opacity-85">
              {script.review.corrections.map((fix, index) => (
                <li key={index}>{fix}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 opacity-70">No spelling, grammar or meaning fixes were needed.</p>
          )}
        </div>
      ) : null}
      {error && <p role="alert" className="mt-2 rounded border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-700 dark:text-red-300">{error}</p>}
      <div className="mt-3 space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium">Title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={140}
            className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium">Spoken hook</span>
          <textarea
            value={hook}
            onChange={(event) => setHook(event.target.value)}
            rows={2}
            maxLength={300}
            className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
          />
        </label>
        <div className="space-y-3">
          {scenes.map((scene, index) => (
            <div key={index} className="rounded border border-black/10 p-3 dark:border-white/10">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold">Scene {index + 1}</h3>
                <button
                  type="button"
                  disabled={busy || scenes.length <= 1}
                  onClick={() => setScenes((prev) => prev.filter((_, i) => i !== index))}
                  className="text-xs text-red-700 disabled:opacity-40 dark:text-red-300"
                >
                  Remove
                </button>
              </div>
              <textarea
                value={scene.narration}
                onChange={(event) => updateScene(index, { narration: event.target.value })}
                rows={2}
                placeholder="Spoken narration"
                className="mt-2 w-full rounded border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-black/40 dark:border-white/15"
              />
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input
                  value={scene.onScreenText}
                  onChange={(event) => updateScene(index, { onScreenText: event.target.value })}
                  placeholder="On-screen headline"
                  maxLength={120}
                  className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-xs outline-none focus:border-black/40 dark:border-white/15"
                />
                <input
                  value={scene.stockQuery ?? ''}
                  onChange={(event) => updateScene(index, { stockQuery: event.target.value })}
                  placeholder="Visual search query (future visuals)"
                  className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-xs outline-none focus:border-black/40 dark:border-white/15"
                />
              </div>
              <textarea
                value={(scene.keyPoints ?? []).join('\n')}
                onChange={(event) =>
                  updateScene(index, {
                    keyPoints: event.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .slice(0, 4),
                  })
                }
                rows={3}
                placeholder={"Key points for motion graphics (one per line, max 4)\ne.g. Fake login page\nVoice call scam"}
                className="mt-2 w-full rounded border border-black/15 bg-transparent px-3 py-2 text-xs outline-none focus:border-black/40 dark:border-white/15"
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  value={scene.stat?.value ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    const label = scene.stat?.label ?? '';
                    updateScene(index, { stat: value.trim() && label.trim() ? { value, label } : undefined });
                  }}
                  placeholder="Big stat, e.g. 99%"
                  maxLength={24}
                  className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-xs outline-none focus:border-black/40 dark:border-white/15"
                />
                <input
                  value={scene.stat?.label ?? ''}
                  onChange={(event) => {
                    const label = event.target.value;
                    const value = scene.stat?.value ?? '';
                    updateScene(index, { stat: value.trim() && label.trim() ? { value, label } : undefined });
                  }}
                  placeholder="Stat label"
                  maxLength={80}
                  className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-xs outline-none focus:border-black/40 dark:border-white/15"
                />
              </div>
            </div>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => setScenes((prev) => [...prev, { narration: '', onScreenText: '', keyPoints: [], stockQuery: '', visualPrompt: '' }])}
            className="rounded border border-black/20 px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-white/20"
          >
            Add scene
          </button>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium">Spoken CTA</span>
          <input
            value={cta}
            onChange={(event) => setCta(event.target.value)}
            maxLength={300}
            className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium">Alternative titles (one per line)</span>
          <textarea
            value={titleOptions}
            onChange={(event) => setTitleOptions(event.target.value)}
            rows={3}
            className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-xs outline-none focus:border-black/40 dark:border-white/15"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
          >
            Save edits
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void approve()}
            className="rounded bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            Approve script &amp; generate voiceover
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction({ action: 'regenerate_script' })}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
          >
            Regenerate
          </button>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium">Request changes</span>
          <textarea
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            rows={2}
            placeholder="e.g. make the hook shorter and add a concrete example"
            className="w-full rounded border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-black/40 dark:border-white/15"
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void requestChanges()}
          className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/20"
        >
          Send changes
        </button>
      </div>
    </section>
  );
}
