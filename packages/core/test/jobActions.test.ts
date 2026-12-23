import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection';
import { createJob, getJob, listJobEvents, transitionJob } from '../src/db/jobs';
import { getLatestFeedback, listFeedback } from '../src/db/feedback';
import { addVersion, getLatestVersion, listVersions } from '../src/db/versions';
import { performJobAction } from '../src/services/jobActions';
import { touchWorkerHeartbeat } from '../src/db/settings';
import type { JobState } from '../src/domain/job';

const dirs: string[] = [];
const dbs: Array<ReturnType<typeof openDb>> = [];
afterEach(() => {
  dbs.splice(0).forEach((db) => db.close());
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const PATH_TO: Partial<Record<JobState, Array<[JobState, JobState]>>> = {
  rendering: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
  ],
  awaiting_video_review: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
  ],
  awaiting_metadata_review: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
    ['awaiting_video_review', 'generating_metadata'],
    ['generating_metadata', 'awaiting_metadata_review'],
  ],
  awaiting_upload_approval: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
    ['awaiting_video_review', 'generating_metadata'],
    ['generating_metadata', 'awaiting_metadata_review'],
    ['awaiting_metadata_review', 'awaiting_upload_approval'],
  ],
  completed: [
    ['ingesting', 'transcribing'],
    ['transcribing', 'planning'],
    ['planning', 'rendering'],
    ['rendering', 'awaiting_video_review'],
    ['awaiting_video_review', 'generating_metadata'],
    ['generating_metadata', 'awaiting_metadata_review'],
    ['awaiting_metadata_review', 'awaiting_upload_approval'],
    ['awaiting_upload_approval', 'completed'],
  ],
};

function setup(state: JobState = 'awaiting_video_review') {
  const dir = mkdtempSync(join(tmpdir(), 'vw-actions-'));
  dirs.push(dir);
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, {
    mode: 'url',
    format: 'short',
    targetDurationSec: 60,
    input: { url: 'https://www.youtube.com/watch?v=abc' },
  });
  for (const [from, to] of PATH_TO[state] ?? []) {
    expect(transitionJob(db, job.id, from, to)).toBe(true);
  }
  return { db, jobId: job.id };
}

const validYoutube = { title: 'My title', description: 'My description', tags: ['a', 'b'] };

describe('video review actions', () => {
  it('only lets the first approve_video win', () => {
    const { db, jobId } = setup();
    const first = performJobAction(db, jobId, { type: 'approve_video' });
    const second = performJobAction(db, jobId, { type: 'approve_video' });
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, code: 'invalid_state' });
    expect(getJob(db, jobId)!.state).toBe('generating_metadata');
    expect(listJobEvents(db, jobId).filter((e) => e.type === 'video_approved')).toHaveLength(1);
  });

  it('records video feedback and goes back to planning', () => {
    const { db, jobId } = setup();
    expect(performJobAction(db, jobId, { type: 'request_video_changes', feedback: ' cut faster ' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
    const fb = getLatestFeedback(db, jobId, 'video');
    expect(fb).toMatchObject({ text: 'cut faster', action: 'revise', versionBefore: 0 });
  });

  it('rejects empty and overlong feedback', () => {
    const { db, jobId } = setup();
    expect(performJobAction(db, jobId, { type: 'request_video_changes', feedback: '   ' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(
      performJobAction(db, jobId, { type: 'request_video_changes', feedback: 'x'.repeat(2001) }),
    ).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(getJob(db, jobId)!.state).toBe('awaiting_video_review');
    expect(listFeedback(db, jobId)).toHaveLength(0);
  });

  it('re-renders the current plan without re-planning or rewriting the script', () => {
    const { db, jobId } = setup();
    expect(performJobAction(db, jobId, { type: 'rerender_video' }).ok).toBe(true);
    expect(getJob(db, jobId)).toMatchObject({ state: 'rendering', selectedVideoVersion: null });
    expect(listJobEvents(db, jobId).some((event) => event.type === 'video_rerender_requested')).toBe(true);
    expect(performJobAction(db, jobId, { type: 'rerender_video' })).toMatchObject({
      ok: false,
      code: 'invalid_state',
    });
  });

  it('regenerate_video records a regenerate action and goes to planning', () => {
    const { db, jobId } = setup();
    expect(performJobAction(db, jobId, { type: 'regenerate_video' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
    expect(getLatestFeedback(db, jobId, 'video')).toMatchObject({ action: 'regenerate', text: '' });
  });

  it('records the selected clip number on approve_video and rejects a missing clip', () => {
    const { db, jobId } = setup();
    addVersion(db, { jobId, kind: 'video', payload: { assetId: 'a1' }, createdBy: 'generated' });
    addVersion(db, { jobId, kind: 'video', payload: { assetId: 'a2' }, createdBy: 'generated' });
    expect(performJobAction(db, jobId, { type: 'approve_video', clipNumber: 2 }).ok).toBe(true);
    expect(getJob(db, jobId)).toMatchObject({ state: 'generating_metadata', selectedVideoVersion: 2 });
    const other = setup();
    expect(performJobAction(other.db, other.jobId, { type: 'approve_video', clipNumber: 9 })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
  });

  it('rejects video actions from the wrong state', () => {
    const { db, jobId } = setup('planning' as JobState);
    expect(performJobAction(db, jobId, { type: 'approve_video' })).toMatchObject({ ok: false, code: 'invalid_state' });
  });
});

describe('caption editing', () => {
  const captions = {
    language: 'hi',
    cues: [
      { startSec: 0, endSec: 2, text: '  yeh video mein hai  ' },
      { startSec: 2, endSec: 4, text: 'spelling fix' },
    ],
  };

  it('saves owner-edited captions during rendering without changing state', () => {
    const { db, jobId } = setup('rendering');
    addVersion(db, { jobId, kind: 'captions', payload: { language: 'hi', cues: captions.cues }, createdBy: 'generated' });
    expect(performJobAction(db, jobId, { type: 'save_captions', captions }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('rendering');
    const versions = listVersions(db, jobId, { kind: 'captions' });
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({
      createdBy: 'owner_edit',
      payload: {
        language: 'hi',
        cues: [
          { startSec: 0, endSec: 2, text: 'yeh video mein hai' },
          { startSec: 2, endSec: 4, text: 'spelling fix' },
        ],
      },
    });
    expect(listJobEvents(db, jobId).some((event) => event.type === 'captions_saved')).toBe(true);
  });

  it('re-renders the video when captions are saved at video review', () => {
    const { db, jobId } = setup();
    addVersion(db, { jobId, kind: 'captions', payload: { cues: captions.cues }, createdBy: 'generated' });
    expect(performJobAction(db, jobId, { type: 'save_captions', captions }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('rendering');
    expect(listJobEvents(db, jobId).some((event) => event.type === 'captions_rerender_requested')).toBe(true);
  });

  it('rejects caption saves before captions exist or with invalid cues', () => {
    const { db, jobId } = setup();
    expect(performJobAction(db, jobId, { type: 'save_captions', captions })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    addVersion(db, { jobId, kind: 'captions', payload: { cues: captions.cues }, createdBy: 'generated' });
    expect(
      performJobAction(db, jobId, {
        type: 'save_captions',
        captions: { cues: [{ startSec: 2, endSec: 1, text: 'bad timing' }] },
      }),
    ).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(performJobAction(db, jobId, { type: 'save_captions', captions: { cues: [] } })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(listVersions(db, jobId, { kind: 'captions' })).toHaveLength(1);
  });

  it('does not allow caption editing after the video is approved', () => {
    const other = setup('awaiting_metadata_review');
    addVersion(other.db, { jobId: other.jobId, kind: 'captions', payload: { cues: captions.cues }, createdBy: 'generated' });
    expect(performJobAction(other.db, other.jobId, { type: 'save_captions', captions })).toMatchObject({
      ok: false,
      code: 'invalid_state',
    });
  });
});

describe('metadata review actions', () => {
  it('approves metadata only from awaiting_metadata_review', () => {
    const { db, jobId } = setup('awaiting_metadata_review');
    expect(performJobAction(db, jobId, { type: 'approve_metadata' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('awaiting_upload_approval');
    expect(performJobAction(db, jobId, { type: 'approve_metadata' })).toMatchObject({
      ok: false,
      code: 'invalid_state',
    });
  });

  it('rejects approve_metadata from awaiting_video_review', () => {
    const { db, jobId } = setup();
    expect(performJobAction(db, jobId, { type: 'approve_metadata' })).toMatchObject({
      ok: false,
      code: 'invalid_state',
    });
  });

  it('request_metadata_changes records feedback and regenerates metadata', () => {
    const { db, jobId } = setup('awaiting_metadata_review');
    expect(performJobAction(db, jobId, { type: 'request_metadata_changes', feedback: 'more clicky' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('generating_metadata');
    expect(getLatestFeedback(db, jobId, 'metadata')).toMatchObject({ text: 'more clicky', action: 'revise' });
  });

  it('regenerate_metadata records a regenerate action', () => {
    const { db, jobId } = setup('awaiting_metadata_review');
    expect(performJobAction(db, jobId, { type: 'regenerate_metadata' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('generating_metadata');
    expect(getLatestFeedback(db, jobId, 'metadata')).toMatchObject({ action: 'regenerate' });
  });

  it('saves valid owner-edited metadata as a new version without changing state', () => {
    const { db, jobId } = setup('awaiting_metadata_review');
    expect(performJobAction(db, jobId, { type: 'save_metadata', platform: 'youtube', metadata: validYoutube }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('awaiting_metadata_review');
    const versions = listVersions(db, jobId, { kind: 'metadata', target: 'youtube' });
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ createdBy: 'owner_edit', payload: validYoutube });
    expect(getLatestVersion(db, jobId, 'metadata', 'youtube')?.number).toBe(1);
  });

  it('rejects invalid metadata and wrong-state saves', () => {
    const { db, jobId } = setup('awaiting_metadata_review');
    expect(
      performJobAction(db, jobId, { type: 'save_metadata', platform: 'youtube', metadata: { title: '' } }),
    ).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(listVersions(db, jobId, { kind: 'metadata' })).toHaveLength(0);
    const other = setup();
    expect(
      performJobAction(other.db, other.jobId, { type: 'save_metadata', platform: 'youtube', metadata: validYoutube }),
    ).toMatchObject({ ok: false, code: 'invalid_state' });
  });
});

describe('complete, cancel and retry', () => {
  it('completes after upload approval', () => {
    const { db, jobId } = setup('awaiting_upload_approval');
    expect(performJobAction(db, jobId, { type: 'complete' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('completed');
    expect(performJobAction(db, jobId, { type: 'complete' })).toMatchObject({ ok: false, code: 'invalid_state' });
  });

  it('cancels an awaiting job immediately', () => {
    const { db, jobId } = setup('awaiting_video_review');
    expect(performJobAction(db, jobId, { type: 'cancel' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('cancelled');
    expect(performJobAction(db, jobId, { type: 'cancel' })).toMatchObject({ ok: false, code: 'invalid_state' });
  });

  it('flags cancelRequested for a processing job while a worker is alive', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vw-actions-'));
    dirs.push(dir);
    const db = openDb(join(dir, 'app.sqlite3'));
    dbs.push(db);
    const job = createJob(db, {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    touchWorkerHeartbeat(db);
    expect(performJobAction(db, job.id, { type: 'cancel' }).ok).toBe(true);
    expect(getJob(db, job.id)).toMatchObject({ state: 'ingesting', cancelRequested: true });
  });

  it('cancels a processing job immediately when no worker heartbeat is recent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vw-actions-'));
    dirs.push(dir);
    const db = openDb(join(dir, 'app.sqlite3'));
    dbs.push(db);
    const job = createJob(db, {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    touchWorkerHeartbeat(db, new Date(Date.now() - 10 * 60_000));
    expect(performJobAction(db, job.id, { type: 'cancel' }).ok).toBe(true);
    expect(getJob(db, job.id)).toMatchObject({ state: 'cancelled', cancelRequested: false });
  });

  it('retries a failed job from its recorded errorState and clears the error', () => {
    const { db, jobId } = setup('awaiting_video_review');
    expect(transitionJob(db, jobId, 'awaiting_video_review', 'planning')).toBe(true);
    expect(
      transitionJob(db, jobId, 'planning', 'failed', { error: 'boom', errorState: 'planning', cancelRequested: true }),
    ).toBe(true);
    expect(performJobAction(db, jobId, { type: 'retry' }).ok).toBe(true);
    expect(getJob(db, jobId)).toMatchObject({
      state: 'planning',
      error: null,
      errorState: null,
      cancelRequested: false,
    });
  });

  it('refuses retry when failed without a processable errorState', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vw-actions-'));
    dirs.push(dir);
    const db = openDb(join(dir, 'app.sqlite3'));
    dbs.push(db);
    const job = createJob(db, {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    expect(transitionJob(db, job.id, 'ingesting', 'failed', { error: 'no state' })).toBe(true);
    expect(performJobAction(db, job.id, { type: 'retry' })).toMatchObject({ ok: false, code: 'invalid_state' });
  });

  it('returns not_found for an unknown job', () => {
    const { db } = setup();
    expect(performJobAction(db, 'missing', { type: 'complete' })).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('keeps exactly one feedback item when two connections request changes for the same job', () => {
    const { db, jobId } = setup();
    const dir = dirs[dirs.length - 1];
    const other = openDb(join(dir, 'app.sqlite3'));
    dbs.push(other);
    const first = performJobAction(db, jobId, { type: 'request_video_changes', feedback: 'one' });
    const second = performJobAction(other, jobId, { type: 'request_video_changes', feedback: 'two' });
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, code: 'invalid_state' });
    expect(listFeedback(db, jobId)).toHaveLength(1);
    expect(getJob(db, jobId)!.state).toBe('planning');
  });
});

function setupTopic(state: 'awaiting_subtopic' | 'awaiting_script_approval' | 'preparing_assets') {
  const dir = mkdtempSync(join(tmpdir(), 'vw-topic-actions-'));
  dirs.push(dir);
  const db = openDb(join(dir, 'app.sqlite3'));
  dbs.push(db);
  const job = createJob(db, {
    mode: 'topic',
    format: 'short',
    targetDurationSec: 60,
    input: { topic: 'AI tools' },
  });
  expect(job.state).toBe('researching');
  expect(transitionJob(db, job.id, 'researching', 'awaiting_subtopic')).toBe(true);
  addVersion(db, {
    jobId: job.id,
    kind: 'subtopics',
    payload: {
      topic: 'AI tools',
      subtopics: [
        { title: 'First idea', angle: 'a', hook: 'h', whyTrending: 'w', sourceUrls: [] },
        { title: 'Second idea', angle: 'b', hook: 'h2', whyTrending: 'w2', sourceUrls: [] },
      ],
    },
    createdBy: 'generated',
  });
  if (state === 'awaiting_subtopic') return { db, jobId: job.id };
  addVersion(db, {
    jobId: job.id,
    kind: 'subtopic_selection',
    payload: { title: 'First idea', angle: 'a', hook: 'h', whyTrending: 'w', sourceUrls: [] },
    createdBy: 'owner_edit',
  });
  expect(transitionJob(db, job.id, 'awaiting_subtopic', 'planning')).toBe(true);
  expect(transitionJob(db, job.id, 'planning', 'awaiting_script_approval')).toBe(true);
  if (state === 'awaiting_script_approval') return { db, jobId: job.id };
  addVersion(db, {
    jobId: job.id,
    kind: 'script',
    payload: {
      title: 'Script',
      hook: 'Hook',
      scenes: [{ narration: 'Scene one.', onScreenText: 'One' }],
      cta: 'Follow',
      titleOptions: [],
    },
    createdBy: 'generated',
  });
  expect(transitionJob(db, job.id, 'awaiting_script_approval', 'preparing_assets')).toBe(true);
  return { db, jobId: job.id };
}

const sampleScript = {
  title: 'Free AI video tools',
  hook: 'You do not need a big budget.',
  scenes: [
    { narration: 'Start with a free script tool.', onScreenText: 'Script first', stockQuery: 'laptop', visualPrompt: 'laptop' },
    { narration: 'Then generate a voiceover.', onScreenText: 'Voiceover', stockQuery: 'microphone', visualPrompt: 'mic' },
  ],
  cta: 'Follow for more.',
  titleOptions: ['Option A', 'Option B'],
};

describe('topic actions', () => {
  it('selects a valid subtopic and rejects an out-of-range one', () => {
    const { db, jobId } = setupTopic('awaiting_subtopic');
    expect(performJobAction(db, jobId, { type: 'select_subtopic', subtopicIndex: 5 })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(performJobAction(db, jobId, { type: 'select_subtopic', subtopicIndex: 1 }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
    expect((getLatestVersion(db, jobId, 'subtopic_selection')!.payload as { title: string }).title).toBe('Second idea');
  });

  it('can regenerate subtopics from the selection state', () => {
    const { db, jobId } = setupTopic('awaiting_subtopic');
    expect(performJobAction(db, jobId, { type: 'regenerate_subtopics' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('researching');
  });

  it('approves a script and moves to preparing assets', () => {
    const { db, jobId } = setupTopic('awaiting_script_approval');
    expect(performJobAction(db, jobId, { type: 'approve_script' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('preparing_assets');
  });

  it('requests script changes with feedback and returns to planning', () => {
    const { db, jobId } = setupTopic('awaiting_script_approval');
    expect(performJobAction(db, jobId, { type: 'request_script_changes', feedback: 'Make the hook shorter' }).ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('planning');
    expect(getLatestFeedback(db, jobId, 'script')).toMatchObject({
      text: 'Make the hook shorter',
      action: 'revise',
    });
  });

  it('saves an edited script without changing state', () => {
    const { db, jobId } = setupTopic('awaiting_script_approval');
    const result = performJobAction(db, jobId, { type: 'save_script', script: sampleScript });
    expect(result.ok).toBe(true);
    expect(getJob(db, jobId)!.state).toBe('awaiting_script_approval');
    const saved = getLatestVersion(db, jobId, 'script')!;
    expect(saved.createdBy).toBe('owner_edit');
    expect(saved.payload).toMatchObject({ title: 'Free AI video tools' });
    const invalid = performJobAction(db, jobId, { type: 'save_script', script: { title: '' } });
    expect(invalid).toMatchObject({ ok: false, code: 'invalid_input' });
  });
});

describe('permanent job deletion', () => {
  it('removes the job, its history and related rows', async () => {
    const { deleteJobPermanently } = await import('../src/db/jobs');
    const { db, jobId } = setup();
    addVersion(db, { jobId, kind: 'video', payload: { assetId: 'x' }, createdBy: 'generated' });
    expect(deleteJobPermanently(db, jobId)).toMatchObject({ ok: true });
    expect(getJob(db, jobId)).toBeNull();
    for (const table of ['job_events', 'versions', 'feedback', 'assets', 'usage']) {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE job_id = ?`).get(jobId) as { n: number };
      expect(row.n, table).toBe(0);
    }
    expect(deleteJobPermanently(db, jobId)).toEqual({ ok: false, code: 'not_found' });
  });

  it('refuses to delete a job while it is processing', async () => {
    const { deleteJobPermanently } = await import('../src/db/jobs');
    const dir = mkdtempSync(join(tmpdir(), 'vw-del-'));
    dirs.push(dir);
    const db = openDb(join(dir, 'app.sqlite3'));
    dbs.push(db);
    const job = createJob(db, {
      mode: 'url',
      format: 'short',
      targetDurationSec: 60,
      input: { url: 'https://www.youtube.com/watch?v=abc' },
    });
    expect(deleteJobPermanently(db, job.id)).toEqual({ ok: false, code: 'processing' });
    expect(getJob(db, job.id)).not.toBeNull();
  });
});
