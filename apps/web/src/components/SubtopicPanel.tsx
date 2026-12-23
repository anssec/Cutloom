'use client';

import type { RunAction, Subtopic } from './jobTypes';

export function SubtopicPanel({
  subtopics,
  busy,
  runAction,
}: {
  subtopics: Subtopic[];
  busy: boolean;
  runAction: RunAction;
}) {
  return (
    <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Choose a subtopic</h2>
          <p className="mt-1 text-xs opacity-70">
            These ideas come from current web results. Pick the one you want the AI to turn into a script and video.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction({ action: 'regenerate_subtopics' })}
          className="rounded border border-black/20 px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-white/20"
        >
          Find fresh ideas
        </button>
      </div>
      <div className="mt-3 grid gap-3">
        {subtopics.map((subtopic, index) => (
          <article key={`${index}-${subtopic.title}`} className="rounded border border-black/10 p-3 text-sm dark:border-white/10">
            <h3 className="font-semibold">{subtopic.title}</h3>
            <p className="mt-1 text-xs opacity-80">
              <span className="font-medium">Angle:</span> {subtopic.angle}
            </p>
            <p className="mt-1 text-xs opacity-80">
              <span className="font-medium">Hook:</span> {subtopic.hook}
            </p>
            <p className="mt-1 text-xs opacity-70">
              <span className="font-medium">Why now:</span> {subtopic.whyTrending}
            </p>
            {subtopic.sourceUrls.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs">
                {subtopic.sourceUrls.map((url) => (
                  <li key={url}>
                    <a href={url} target="_blank" rel="noreferrer" className="underline opacity-70 hover:opacity-100">
                      {url}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction({ action: 'select_subtopic', subtopicIndex: index })}
              className="mt-2 rounded bg-black px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
            >
              Use this idea
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
