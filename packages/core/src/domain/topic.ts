import { z } from 'zod';

export const subtopicSchema = z.object({
  title: z.string().min(1).max(140),
  angle: z.string().min(1).max(320),
  hook: z.string().min(1).max(220),
  whyTrending: z.string().min(1).max(400),
  sourceUrls: z.array(z.string()).max(6).default([]),
});

export type Subtopic = z.infer<typeof subtopicSchema>;

export const subtopicsSchema = z.object({
  topic: z.string().optional(),
  subtopics: z.array(subtopicSchema).min(1).max(8),
});

export type Subtopics = z.infer<typeof subtopicsSchema>;

export const sceneStatSchema = z.object({
  value: z.string().min(1).max(24),
  label: z.string().min(1).max(80),
});

export type SceneStat = z.infer<typeof sceneStatSchema>;

export const scriptSceneSchema = z.object({
  narration: z.string().min(1).max(1200),
  onScreenText: z.string().max(120).default(''),
  keyPoints: z.array(z.string().min(1).max(80)).max(4).optional(),
  stat: sceneStatSchema.optional(),
  visualPrompt: z.string().max(400).optional(),
  stockQuery: z.string().max(160).optional(),
});

export type ScriptScene = z.infer<typeof scriptSceneSchema>;

export const scriptReviewSchema = z.object({
  summary: z.string().min(1).max(800),
  corrections: z.array(z.string().min(1).max(300)).max(30).default([]),
});

export type ScriptReview = z.infer<typeof scriptReviewSchema>;

const topicScriptBaseSchema = z.object({
  title: z.string().min(1).max(140),
  hook: z.string().min(1).max(300),
  scenes: z.array(scriptSceneSchema).min(1).max(25),
  cta: z.string().max(300).default(''),
  titleOptions: z.array(z.string()).max(8).default([]),
});

export const topicScriptSchema = topicScriptBaseSchema.extend({
  /** Proofread result attached by the planning step before the owner reviews the script. */
  review: scriptReviewSchema.optional(),
});

export type TopicScript = z.infer<typeof topicScriptSchema>;

export const scriptPatchSchema = z.object({
  path: z.string().min(1).max(120),
  value: z.string().max(1500),
});

export type ScriptPatch = z.infer<typeof scriptPatchSchema>;

/** Output of the proofreading pass: a meaning summary, fix list and only the changed fields. */
export const topicScriptProofreadSchema = z.object({
  review: scriptReviewSchema,
  patches: z.array(scriptPatchSchema).max(80).default([]),
});

export type TopicScriptProofread = z.infer<typeof topicScriptProofreadSchema>;

function cloneScriptWithoutReview(script: TopicScript): TopicScript {
  const { review: _review, ...rest } = script;
  return JSON.parse(JSON.stringify(rest)) as TopicScript;
}

/**
 * Apply proofreading patches to a script. Patch paths address existing fields only:
 * title, hook, cta, titleOptions.<i>, scenes.<i>.narration, scenes.<i>.onScreenText,
 * scenes.<i>.stockQuery, scenes.<i>.visualPrompt, scenes.<i>.keyPoints.<i>,
 * scenes.<i>.stat.value and scenes.<i>.stat.label. Scenes and list lengths cannot change.
 * Returns null when a path is invalid or the patched script no longer validates.
 */
export function applyScriptPatches(script: TopicScript, patches: ScriptPatch[]): TopicScript | null {
  const next = cloneScriptWithoutReview(script);
  for (const patch of patches) {
    const parts = patch.path.split('.');
    const head = parts[0];
    if (parts.length === 1 && (head === 'title' || head === 'hook' || head === 'cta')) {
      next[head] = patch.value;
      continue;
    }
    if (head === 'titleOptions' && parts.length === 2) {
      const index = Number(parts[1]);
      if (!Number.isInteger(index) || index < 0 || index >= next.titleOptions.length) return null;
      next.titleOptions[index] = patch.value;
      continue;
    }
    if (head === 'scenes' && parts.length >= 3) {
      const sceneIndex = Number(parts[1]);
      if (!Number.isInteger(sceneIndex) || sceneIndex < 0 || sceneIndex >= next.scenes.length) return null;
      const scene = next.scenes[sceneIndex]!;
      const field = parts[2];
      if (parts.length === 3) {
        if (field === 'narration' || field === 'onScreenText' || field === 'stockQuery' || field === 'visualPrompt') {
          scene[field] = patch.value;
          continue;
        }
        return null;
      }
      if (parts.length === 4 && field === 'keyPoints') {
        const pointIndex = Number(parts[3]);
        if (
          !scene.keyPoints ||
          !Number.isInteger(pointIndex) ||
          pointIndex < 0 ||
          pointIndex >= scene.keyPoints.length
        ) {
          return null;
        }
        scene.keyPoints[pointIndex] = patch.value;
        continue;
      }
      if (parts.length === 4 && field === 'stat') {
        const statField = parts[3];
        if (!scene.stat || (statField !== 'value' && statField !== 'label')) return null;
        scene.stat[statField] = patch.value;
        continue;
      }
      return null;
    }
    return null;
  }
  const parsed = topicScriptSchema.safeParse(next);
  return parsed.success ? parsed.data : null;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export const topicVisualPointsSceneSchema = z.object({
  keyPoints: z.array(z.string().min(1).max(80)).min(1).max(6),
  stat: sceneStatSchema.optional(),
});

export const topicVisualPointsSchema = z.object({
  scenes: z.array(topicVisualPointsSceneSchema).min(1).max(25),
});

export type TopicVisualPoints = z.infer<typeof topicVisualPointsSchema>;
