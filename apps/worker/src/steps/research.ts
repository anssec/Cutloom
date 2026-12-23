import { addJobEvent, addVersion, transitionJob } from '@video-workflow/core/db';
import { humanizeDeep, subtopicsSchema, type SearchResult } from '@video-workflow/core/domain';
import { buildSubtopicPrompt } from '@video-workflow/core/prompts';
import type { StepHandler } from '../runner';
import { recordLlmUsage } from './shared';
import type { StepDeps } from './types';

export function createResearchStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job, db } = ctx;
    if (job.mode !== 'topic') throw new Error('Research step requires a topic job');
    const topic = (job.input as { topic?: string }).topic?.trim();
    if (!topic) throw new Error('Topic is missing');
    if (!deps.searchWeb) throw new Error('Web search is not configured');

    const queries = [`${topic} trending news`, `${topic} latest updates`, `${topic} explained`];
    const results: SearchResult[] = [];
    const seen = new Set<string>();
    for (const query of queries) {
      try {
        const found = await deps.searchWeb(query, { limit: 5, signal: ctx.signal });
        for (const item of found) {
          if (seen.has(item.url)) continue;
          seen.add(item.url);
          results.push(item);
        }
      } catch (error) {
        ctx.log(`search failed for "${query}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    ctx.log(`web search returned ${results.length} results for "${topic}"`);
    const prompt = buildSubtopicPrompt({
      topic,
      format: job.format,
      targetDurationSec: job.targetDurationSec,
      searchResults: results.slice(0, 8),
      today: new Date().toISOString().slice(0, 10),
    });
    const completion = await deps.llm.completeJson({
      task: 'topic_subtopics',
      ...prompt,
      schema: subtopicsSchema,
      temperature: 0.6,
      signal: ctx.signal,
    });
    const parsed = subtopicsSchema.parse(completion.data);
    parsed.subtopics = parsed.subtopics.map((subtopic) => ({
      ...subtopic,
      sourceUrls: subtopic.sourceUrls.filter((url) => /^https?:\/\//i.test(url)),
    }));
    recordLlmUsage(db, job.id, 'topic_subtopics', completion.usage, { provider: completion.provider, model: completion.model });
    addVersion(db, {
      jobId: job.id,
      kind: 'subtopics',
      payload: humanizeDeep({ ...parsed, topic }),
      createdBy: 'generated',
    });
    addJobEvent(db, job.id, 'subtopics_ready', `${parsed.subtopics.length} subtopic ideas ready.`);
    transitionJob(db, job.id, 'researching', 'awaiting_subtopic');
  };
}
