import type { ApiEvent, ApiFeedback } from './jobTypes';

interface FeedItem {
  at: string;
  label: string;
  message: string;
}

export function ActivityFeed({ events, feedback }: { events: ApiEvent[]; feedback: ApiFeedback[] }) {
  const items: FeedItem[] = [
    ...events.map((event) => ({ at: event.at, label: event.type, message: event.message })),
    ...feedback.map((item) => ({
      at: item.createdAt,
      label: `feedback: ${item.target} (${item.action})`,
      message: item.text || '(no text)',
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section className="mt-6">
      <h2 className="mb-2 text-sm font-semibold">Activity</h2>
      {items.length === 0 ? (
        <p className="text-sm opacity-70">Nothing has happened yet.</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {items.map((item, index) => (
            <li key={`${item.at}-${item.label}-${index}`} className="flex flex-wrap gap-x-2 rounded border border-black/5 px-2 py-1.5 dark:border-white/10">
              <span className="opacity-60">{new Date(item.at).toLocaleString()}</span>
              <span className="font-mono opacity-70">{item.label}</span>
              <span className="min-w-0 whitespace-pre-wrap break-words">{item.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
