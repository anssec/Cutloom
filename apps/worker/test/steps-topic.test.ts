import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import {
  addAsset,
  addVersion,
  createJob,
  getJob,
  getLatestVersion,
  listAssets,
  listVersions,
  openDb,
  transitionJob,
} from '@video-workflow/core/db';
import type { JobFormat, JobInput, Transcript } from '@video-workflow/core/domain';
import type { StepContext } from '../src/runner';
import { createPlanStep } from '../src/steps/plan';
import { createPrepareAssetsStep } from '../src/steps/prepareAssets';
import { createResearchStep } from '../src/steps/research';
import { createRenderStep } from '../src/steps/render';
import type { StepDeps } from '../src/steps/types';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function makeLlm(handler: (args: { task: string; system: string; user: string }) => unknown | Promise<unknown>): StepDeps['llm'] {
  return {
    async completeJson<T>(args: {
      task: string;
      system: string;
      user: string;
      schema: ZodType<T>;
      temperature?: number;
    }): Promise<{ data: T; usage: { promptTokens: number; completionTokens: number } }> {
      const data = await handler({ task: args.task, system: args.system, user: args.user });
      return { data: data as T, usage: { promptTokens: 10, completionTokens: 5 } };
    },
  };
}

function makeDeps(llm: StepDeps['llm'], extra: Partial<StepDeps> = {}): StepDeps {
  return {
    probeMedia: async () => ({ durationSec: 10, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true }),
    downloadUrl: async () => {
      throw new Error('unused');
    },
    transcribeAudio: async () => {
      throw new Error('unused');
    },
    renderVideo: async () => {
      throw new Error('unused');
    },
    llm,
    config: { whisperModel: 'small', whisperPython: 'python3', transcribeScript: '/app/tools/transcribe.py' },
    ...extra,
  };
}

const sampleScript = {
  title: 'Free AI video tools',
  hook: 'You do not need a big budget.',
  scenes: [
    { narration: 'Start with a free script tool today.', onScreenText: 'Script first' },
    { narration: 'Then generate a voiceover in seconds.', onScreenText: 'Voiceover' },
  ],
  cta: 'Follow for more.',
  titleOptions: ['Option A', 'Option B'],
};

const sampleTranscript: Transcript = {
  language: 'en',
  text: 'You do not need a big budget. Start with a free script tool today. Then generate a voiceover in seconds. Follow for more.',
  words: [
    { text: 'You', start: 0, end: 0.2 },
    { text: 'do', start: 0.2, end: 0.4 },
    { text: 'not', start: 0.4, end: 0.6 },
    { text: 'need', start: 0.6, end: 0.8 },
    { text: 'a', start: 0.8, end: 0.9 },
    { text: 'big', start: 0.9, end: 1.1 },
    { text: 'budget.', start: 1.1, end: 1.5 },
    { text: 'Follow', start: 8, end: 8.3 },
    { text: 'for', start: 8.3, end: 8.5 },
    { text: 'more.', start: 8.5, end: 9 },
  ],
};

function topicSetup(format: JobFormat = 'short', input: JobInput = { topic: 'AI tools' }) {
  const dir = mkdtempSync(join(tmpdir(), 'vw-topic-'));
  dirs.push(dir);
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, {
    mode: 'topic',
    format,
    targetDurationSec: 60,
    input,
  });
  const ctx = (): StepContext => ({
    db,
    job: getJob(db, job.id)!,
    dataDir: dir,
    signal: new AbortController().signal,
    log: () => {},
  });
  return { dir, db, jobId: job.id, ctx };
}

const subtopics = [
  { title: 'Free AI video tools', angle: 'How creators use them', hook: 'No budget needed', whyTrending: 'Creators are talking about it', sourceUrls: [] },
  { title: 'Second idea', angle: 'Another angle', hook: 'Hook two', whyTrending: 'Also trending', sourceUrls: [] },
];

describe('topic pipeline steps', () => {
  it('researches the web and stores subtopic suggestions', async () => {
    const { db, jobId, ctx } = topicSetup();
    const queries: string[] = [];
    const stepDeps = makeDeps(makeLlm(({ task, user }) => {
      expect(task).toBe('topic_subtopics');
      expect(user).toContain('AI tools');
      return { subtopics };
    }), {
      searchWeb: async (query) => {
        queries.push(query);
        return [{ title: 'Trend article', url: 'https://example.com/trend', snippet: 'Something trending' }];
      },
    });
    await createResearchStep(stepDeps)(ctx());
    expect(queries.length).toBeGreaterThan(0);
    expect(getJob(db, jobId)!.state).toBe('awaiting_subtopic');
    const version = getLatestVersion(db, jobId, 'subtopics')!;
    expect(version.payload).toMatchObject({ subtopics: [{ title: 'Free AI video tools' }, { title: 'Second idea' }] });
  });

  it('writes a script after a subtopic is selected', async () => {
    const { db, jobId, ctx } = topicSetup();
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    addVersion(db, { jobId, kind: 'subtopic_selection', payload: subtopics[0], createdBy: 'owner_edit' });
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    const tasks: string[] = [];
    const stepDeps = makeDeps(makeLlm(({ task, user }) => {
      tasks.push(task);
      if (task === 'topic_script_proofread') {
        expect(user).toContain('Proofread this video script');
        return {
          review: {
            summary: 'A short video about free AI tools for creators.',
            corrections: ['Fixed "recieve" to "receive".'],
          },
          patches: [{ path: 'title', value: 'Free AI video tools for creators' }],
        };
      }
      expect(user).toContain('Free AI video tools');
      return sampleScript;
    }));
    await createPlanStep(stepDeps)(ctx());
    expect(tasks).toEqual(['topic_script', 'topic_script_proofread']);
    expect(getJob(db, jobId)!.state).toBe('awaiting_script_approval');
    const version = getLatestVersion(db, jobId, 'script')!;
    expect(version.payload).toMatchObject({
      title: 'Free AI video tools for creators',
      review: {
        summary: 'A short video about free AI tools for creators.',
        corrections: ['Fixed "recieve" to "receive".'],
      },
    });
    const proofEvent = db
      .prepare('SELECT type, message FROM job_events WHERE job_id = ? AND type = ?')
      .get(jobId, 'script_proofread') as { type: string; message: string } | undefined;
    expect(proofEvent?.message).toContain('Fixed');
  });

  it('generates voiceover, transcribes it and prepares a render plan', async () => {
    const { dir, db, jobId, ctx } = topicSetup();
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'awaiting_script_approval')).toBe(true);
    addVersion(db, { jobId, kind: 'script', payload: sampleScript, createdBy: 'generated' });
    expect(transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
    const voiceCalls: Array<{ text: string; language: string }> = [];
    const transcriptDir = join(dir, 'audio', 'voice-transcript');
    mkdirSync(transcriptDir, { recursive: true });
    const transcriptPath = join(transcriptDir, 'transcript.json');
    writeFileSync(transcriptPath, JSON.stringify(sampleTranscript));
    const stepDeps = makeDeps(makeLlm(() => {
      throw new Error('unused');
    }), {
      synthesizeVoice: async ({ text, language, outputPath }) => {
        voiceCalls.push({ text, language });
        mkdirSync(join(outputPath, '..'), { recursive: true });
        writeFileSync(outputPath, 'fake wav');
        return { outputPath };
      },
      transcribeAudio: async () => ({ transcript: sampleTranscript, transcriptPath }),
    });
    await createPrepareAssetsStep(stepDeps)(ctx());
    expect(voiceCalls).toHaveLength(1);
    expect(voiceCalls[0].language).toBe('en');
    expect(voiceCalls[0].text).toContain('You do not need a big budget.');
    expect(voiceCalls[0].text).toContain('Follow for more.');
    expect(getJob(db, jobId)!.state).toBe('rendering');
    expect(listAssets(db, jobId, 'voiceover')).toHaveLength(1);
    expect(listAssets(db, jobId, 'transcript')).toHaveLength(1);
    expect(getLatestVersion(db, jobId, 'voiceover')).not.toBeNull();
    const captions = getLatestVersion(db, jobId, 'captions');
    expect(captions).not.toBeNull();
    expect(captions!.payload).toMatchObject({ language: 'en' });
    expect((captions!.payload as { cues: Array<{ text: string }> }).cues.length).toBeGreaterThan(0);
    expect((captions!.payload as { cues: Array<{ text: string }> }).cues[0].text).toContain('You do not need');
    const plan = getLatestVersion(db, jobId, 'plan')!;
    expect(plan.payload).toMatchObject({ title: 'Free AI video tools', segments: [{ start: 0, end: 10 }] });
  });

  it('uses the Hindi voice profile when the topic language is Hinglish', async () => {
    const { dir, db, jobId, ctx } = topicSetup('short', { topic: 'AI tools', language: 'hi' });
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'awaiting_script_approval')).toBe(true);
    addVersion(db, { jobId, kind: 'script', payload: sampleScript, createdBy: 'generated' });
    expect(transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
    const transcriptDir = join(dir, 'audio', 'voice-transcript');
    mkdirSync(transcriptDir, { recursive: true });
    const transcriptPath = join(transcriptDir, 'transcript.json');
    writeFileSync(transcriptPath, JSON.stringify(sampleTranscript));
    const languages: string[] = [];
    const stepDeps = makeDeps(makeLlm(() => {
      throw new Error('unused');
    }), {
      synthesizeVoice: async ({ language, outputPath, text }) => {
        languages.push(`${language}:${text.slice(0, 20)}`);
        mkdirSync(join(outputPath, '..'), { recursive: true });
        writeFileSync(outputPath, 'fake wav');
        return { outputPath };
      },
      transcribeAudio: async () => ({ transcript: sampleTranscript, transcriptPath }),
    });
    await createPrepareAssetsStep(stepDeps)(ctx());
    expect(languages[0]?.startsWith('hi:')).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('rendering');
  });

  it('renders a topic job through the topic motion-graphics renderer', async () => {
    const { dir, db, jobId, ctx } = topicSetup();
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'awaiting_script_approval')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
    expect(transitionJob(db, jobId, 'preparing_assets', 'rendering')).toBe(true);
    addVersion(db, { jobId, kind: 'script', payload: sampleScript, createdBy: 'generated' });
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: { title: sampleScript.title, hookText: sampleScript.hook, segments: [{ start: 0, end: 10, reason: 'topic' }] },
      createdBy: 'generated',
    });
    const voicePath = join(dir, 'audio', 'voiceover.wav');
    mkdirSync(join(dir, 'audio'), { recursive: true });
    writeFileSync(voicePath, 'fake');
    addAsset(db, { jobId, kind: 'voiceover', path: voicePath, meta: { durationSec: 10 } });
    const transcriptPath = join(dir, 'transcript.json');
    writeFileSync(transcriptPath, JSON.stringify(sampleTranscript));
    addAsset(db, { jobId, kind: 'transcript', path: transcriptPath });
    let topicRenderCalls = 0;
    const stepDeps = makeDeps(makeLlm(() => {
      throw new Error('unused');
    }), {
      renderTopicVideo: async ({ outputPath }) => {
        topicRenderCalls += 1;
        mkdirSync(join(outputPath, '..'), { recursive: true });
        writeFileSync(outputPath, 'fake mp4');
        return { outputPath, durationSec: 10, captionsPath: join(dir, 'captions.ass') };
      },
    });
    await createRenderStep(stepDeps)(ctx());
    expect(topicRenderCalls).toBe(1);
    expect(getJob(db, jobId)).toMatchObject({ state: 'awaiting_video_review', currentVideoVersion: 1 });
    const video = getLatestVersion(db, jobId, 'video')!;
    expect(video.payload).toMatchObject({ topic: true, clipTitle: 'Free AI video tools', format: 'short' });
  });

  it('passes the animated visual style to the topic renderer', async () => {
    const { dir, db, jobId, ctx } = topicSetup('short', { topic: 'AI tools', visualStyle: 'animated', animatedStyle: 'clean-vector' });
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'awaiting_script_approval')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
    expect(transitionJob(db, jobId, 'preparing_assets', 'rendering')).toBe(true);
    addVersion(db, { jobId, kind: 'script', payload: sampleScript, createdBy: 'generated' });
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: { title: sampleScript.title, hookText: sampleScript.hook, segments: [{ start: 0, end: 10, reason: 'topic' }] },
      createdBy: 'generated',
    });
    const voicePath = join(dir, 'audio', 'voiceover.wav');
    mkdirSync(join(dir, 'audio'), { recursive: true });
    writeFileSync(voicePath, 'fake');
    addAsset(db, { jobId, kind: 'voiceover', path: voicePath, meta: { durationSec: 10 } });
    const transcriptPath = join(dir, 'transcript.json');
    writeFileSync(transcriptPath, JSON.stringify(sampleTranscript));
    addAsset(db, { jobId, kind: 'transcript', path: transcriptPath });
    const seenRenderers: Array<string | undefined> = [];
    const seenStyles: Array<string | undefined> = [];
    const stepDeps = makeDeps(makeLlm(() => {
      throw new Error('unused');
    }), {
      renderTopicVideo: async ({ outputPath, renderer, animatedStyle }) => {
        seenRenderers.push(renderer);
        seenStyles.push(animatedStyle);
        mkdirSync(join(outputPath, '..'), { recursive: true });
        writeFileSync(outputPath, 'fake mp4');
        return { outputPath, durationSec: 10, captionsPath: join(dir, 'captions.ass') };
      },
    });
    await createRenderStep(stepDeps)(ctx());
    expect(seenRenderers).toEqual(['animated']);
    expect(seenStyles).toEqual(['clean-vector']);
    expect(getJob(db, jobId)!.state).toBe('awaiting_video_review');
  });

  it('uses owner-edited captions and renders again when captions change during rendering', async () => {
    const { dir, db, jobId, ctx } = topicSetup();
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'awaiting_script_approval')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
    expect(transitionJob(db, jobId, 'preparing_assets', 'rendering')).toBe(true);
    addVersion(db, { jobId, kind: 'script', payload: sampleScript, createdBy: 'generated' });
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: { title: sampleScript.title, hookText: sampleScript.hook, segments: [{ start: 0, end: 10, reason: 'topic' }] },
      createdBy: 'generated',
    });
    const voicePath = join(dir, 'audio', 'voiceover.wav');
    mkdirSync(join(dir, 'audio'), { recursive: true });
    writeFileSync(voicePath, 'fake');
    addAsset(db, { jobId, kind: 'voiceover', path: voicePath, meta: { durationSec: 10 } });
    const transcriptPath = join(dir, 'transcript.json');
    writeFileSync(transcriptPath, JSON.stringify(sampleTranscript));
    addAsset(db, { jobId, kind: 'transcript', path: transcriptPath });
    addVersion(db, {
      jobId,
      kind: 'captions',
      payload: { language: 'en', cues: [{ startSec: 0, endSec: 5, text: 'original spelling' }] },
      createdBy: 'generated',
    });

    const seenCaptions: string[][] = [];
    const stepDeps = makeDeps(makeLlm(() => {
      throw new Error('unused');
    }), {
      renderTopicVideo: async ({ outputPath, captions }) => {
        seenCaptions.push((captions ?? []).map((cue) => cue.text));
        mkdirSync(join(outputPath, '..'), { recursive: true });
        writeFileSync(outputPath, 'fake mp4');
        if (seenCaptions.length === 1) {
          addVersion(db, {
            jobId,
            kind: 'captions',
            payload: { language: 'en', cues: [{ startSec: 0, endSec: 5, text: 'fixed spelling' }] },
            createdBy: 'owner_edit',
          });
        }
        return { outputPath, durationSec: 10, captionsPath: join(dir, 'captions.ass') };
      },
    });
    await createRenderStep(stepDeps)(ctx());
    expect(seenCaptions).toEqual([['original spelling'], ['fixed spelling']]);
    expect(getJob(db, jobId)).toMatchObject({ state: 'awaiting_video_review', currentVideoVersion: 2 });
    expect(listVersions(db, jobId, { kind: 'video' })).toHaveLength(2);
  });

  it('adds short English on-screen points to older scripts that only have narration', async () => {
    const { dir, db, jobId, ctx } = topicSetup();
    expect(transitionJob(db, jobId, 'researching', 'awaiting_subtopic')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_subtopic', 'planning')).toBe(true);
    expect(transitionJob(db, jobId, 'planning', 'awaiting_script_approval')).toBe(true);
    expect(transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
    expect(transitionJob(db, jobId, 'preparing_assets', 'rendering')).toBe(true);
    addVersion(db, { jobId, kind: 'script', payload: sampleScript, createdBy: 'generated' });
    addVersion(db, {
      jobId,
      kind: 'plan',
      payload: { title: sampleScript.title, hookText: sampleScript.hook, segments: [{ start: 0, end: 10, reason: 'topic' }] },
      createdBy: 'generated',
    });
    const voicePath = join(dir, 'audio', 'voiceover.wav');
    mkdirSync(join(dir, 'audio'), { recursive: true });
    writeFileSync(voicePath, 'fake');
    addAsset(db, { jobId, kind: 'voiceover', path: voicePath, meta: { durationSec: 10 } });
    const transcriptPath = join(dir, 'transcript.json');
    writeFileSync(transcriptPath, JSON.stringify(sampleTranscript));
    addAsset(db, { jobId, kind: 'transcript', path: transcriptPath });

    const llmTasks: string[] = [];
    let renderedKeyPoints: string[][] = [];
    const stepDeps = makeDeps(makeLlm(({ task }) => {
      llmTasks.push(task);
      return {
        scenes: [
          { keyPoints: ['Script first', 'Free tool'], stat: { value: '2x', label: 'faster writing' } },
          { keyPoints: ['Instant voiceover', 'Fast output'] },
        ],
      };
    }), {
      renderTopicVideo: async ({ script, outputPath }) => {
        renderedKeyPoints = script.scenes.map((scene) => scene.keyPoints ?? []);
        mkdirSync(join(outputPath, '..'), { recursive: true });
        writeFileSync(outputPath, 'fake mp4');
        return { outputPath, durationSec: 10, captionsPath: join(dir, 'captions.ass') };
      },
    });
    await createRenderStep(stepDeps)(ctx());
    expect(llmTasks).toEqual(['topic_visual_points']);
    expect(renderedKeyPoints).toEqual([
      ['Script first', 'Free tool'],
      ['Instant voiceover', 'Fast output'],
    ]);
    const latestScript = getLatestVersion(db, jobId, 'script')!;
    expect(latestScript.payload).toMatchObject({
      scenes: [
        { narration: sampleScript.scenes[0].narration, keyPoints: ['Script first', 'Free tool'] },
        { narration: sampleScript.scenes[1].narration, keyPoints: ['Instant voiceover', 'Fast output'] },
      ],
    });
    expect(getJob(db, jobId)!.state).toBe('awaiting_video_review');
  });
});
