import type { Db } from '../db/connection';
import { addJobEvent, getJob, transitionJob, updateJob } from '../db/jobs';
import { listAssets } from '../db/assets';
import { addFeedback } from '../db/feedback';
import { addVersion, getLatestVersion, listVersions } from '../db/versions';
import { isWorkerAlive } from '../db/settings';
import { isProcessingState, type Job, type JobState } from '../domain/job';
import { metadataSchemaFor } from '../domain/metadata';
import { subtopicsSchema, topicScriptSchema } from '../domain/topic';
import { captionTrackSchema, normalizeCaptionCues } from '../domain/captions';
import { humanizeDeep } from '../domain/humanize';

export type JobAction =
  | { type: 'select_subtopic'; subtopicIndex: number }
  | { type: 'regenerate_subtopics' }
  | { type: 'approve_script' }
  | { type: 'request_script_changes'; feedback: string }
  | { type: 'regenerate_script'; feedback?: string }
  | { type: 'save_script'; script: unknown }
  | { type: 'approve_video'; clipNumber?: number }
  | { type: 'request_video_changes'; feedback: string }
  | { type: 'regenerate_video'; feedback?: string }
  | { type: 'rerender_video' }
  | { type: 'save_captions'; captions: unknown }
  | { type: 'approve_metadata' }
  | { type: 'request_metadata_changes'; feedback: string }
  | { type: 'regenerate_metadata'; feedback?: string }
  | { type: 'save_metadata'; platform: 'youtube' | 'instagram'; metadata: unknown }
  | { type: 'complete' }
  | { type: 'cancel' }
  | { type: 'retry' };

export type JobActionResult =
  | { ok: true; job: Job }
  | { ok: false; code: 'not_found' | 'invalid_state' | 'invalid_input'; message: string };

const MAX_FEEDBACK_LENGTH = 2000;
const CAPTION_EDITABLE_STATES: readonly JobState[] = [
  'planning',
  'preparing_assets',
  'rendering',
  'awaiting_video_review',
];
const CANCELLABLE_AWAITING: readonly JobState[] = [
  'awaiting_subtopic',
  'awaiting_script_approval',
  'awaiting_voiceover',
  'awaiting_video_review',
  'awaiting_metadata_review',
  'awaiting_upload_approval',
  'failed',
];

function fail(code: 'not_found' | 'invalid_state' | 'invalid_input', message: string): JobActionResult {
  return { ok: false, code, message };
}

function normalizeFeedback(text: string, required: boolean): { ok: true; text: string } | { ok: false; message: string } {
  const trimmed = text.trim();
  if (required && trimmed.length === 0) return { ok: false, message: 'Feedback is required.' };
  if (trimmed.length > MAX_FEEDBACK_LENGTH) {
    return { ok: false, message: `Feedback must be ${MAX_FEEDBACK_LENGTH} characters or fewer.` };
  }
  return { ok: true, text: trimmed };
}

export function performJobAction(db: Db, jobId: string, action: JobAction): JobActionResult {
  const run = db.transaction((): JobActionResult => {
    const job = getJob(db, jobId);
    if (!job) return fail('not_found', 'Job not found.');

    const invalidState = () =>
      fail('invalid_state', `Cannot ${action.type.replaceAll('_', ' ')} while the job is ${job.state}.`);

    switch (action.type) {
      case 'select_subtopic': {
        if (job.state !== 'awaiting_subtopic') return invalidState();
        const subtopicsVersion = getLatestVersion(db, jobId, 'subtopics');
        if (!subtopicsVersion) return fail('invalid_input', 'Subtopics are not ready yet.');
        const parsed = subtopicsSchema.safeParse(subtopicsVersion.payload);
        if (!parsed.success) return fail('invalid_input', 'Subtopics are not valid.');
        if (!Number.isInteger(action.subtopicIndex) || action.subtopicIndex < 0 || action.subtopicIndex >= parsed.data.subtopics.length) {
          return fail('invalid_input', 'Choose a valid subtopic.');
        }
        const subtopic = parsed.data.subtopics[action.subtopicIndex];
        if (!transitionJob(db, jobId, 'awaiting_subtopic', 'planning')) return invalidState();
        addVersion(db, {
          jobId,
          kind: 'subtopic_selection',
          payload: subtopic,
          createdBy: 'owner_edit',
        });
        addJobEvent(db, jobId, 'subtopic_selected', `Subtopic selected: ${subtopic.title}`);
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'regenerate_subtopics': {
        if (job.state !== 'awaiting_subtopic') return invalidState();
        if (!transitionJob(db, jobId, 'awaiting_subtopic', 'researching')) return invalidState();
        addJobEvent(db, jobId, 'subtopics_regenerate_requested', 'Finding fresh subtopic ideas.');
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'approve_script': {
        if (job.state !== 'awaiting_script_approval') return invalidState();
        if (!transitionJob(db, jobId, 'awaiting_script_approval', 'preparing_assets')) return invalidState();
        addJobEvent(db, jobId, 'script_approved', 'Script approved; generating voiceover and visuals.');
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'request_script_changes':
      case 'regenerate_script': {
        if (job.state !== 'awaiting_script_approval') return invalidState();
        const fb = normalizeFeedback(action.feedback ?? '', action.type === 'request_script_changes');
        if (!fb.ok) return fail('invalid_input', fb.message);
        const isRevise = action.type === 'request_script_changes';
        if (!transitionJob(db, jobId, 'awaiting_script_approval', 'planning')) return invalidState();
        addFeedback(db, {
          jobId,
          target: 'script',
          versionBefore: 0,
          text: fb.text,
          action: isRevise ? 'revise' : 'regenerate',
        });
        addJobEvent(
          db,
          jobId,
          isRevise ? 'script_changes_requested' : 'script_regenerate_requested',
          isRevise ? 'Changes requested for the script; rewriting.' : 'Script regeneration requested; rewriting.',
        );
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'save_script': {
        if (job.state !== 'awaiting_script_approval') return invalidState();
        const parsed = topicScriptSchema.safeParse(action.script);
        if (!parsed.success) return fail('invalid_input', 'Script is not valid.');
        addVersion(db, {
          jobId,
          kind: 'script',
          payload: humanizeDeep(parsed.data),
          createdBy: 'owner_edit',
        });
        addJobEvent(db, jobId, 'script_saved', 'Script edits saved.');
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'approve_video': {
        if (job.state !== 'awaiting_video_review') return invalidState();
        let selectedVersion = job.currentVideoVersion;
        if (action.clipNumber !== undefined) {
          if (!Number.isInteger(action.clipNumber) || action.clipNumber <= 0) {
            return fail('invalid_input', 'Clip number must be a positive integer.');
          }
          const exists = listVersions(db, jobId, { kind: 'video' }).some(
            (version) => version.number === action.clipNumber,
          );
          if (!exists) return fail('invalid_input', 'Selected clip was not found.');
          selectedVersion = action.clipNumber;
        }
        if (!transitionJob(db, jobId, 'awaiting_video_review', 'generating_metadata')) return invalidState();
        if (selectedVersion > 0) updateJob(db, jobId, { selectedVideoVersion: selectedVersion });
        addJobEvent(
          db,
          jobId,
          'video_approved',
          selectedVersion > 0
            ? `Video approved (clip ${selectedVersion}); generating metadata.`
            : 'Video approved; generating metadata.',
        );
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'request_video_changes':
      case 'regenerate_video': {
        if (job.state !== 'awaiting_video_review') return invalidState();
        const fb = normalizeFeedback(action.feedback ?? '', action.type === 'request_video_changes');
        if (!fb.ok) return fail('invalid_input', fb.message);
        const isRevise = action.type === 'request_video_changes';
        if (!transitionJob(db, jobId, 'awaiting_video_review', 'planning')) return invalidState();
        updateJob(db, jobId, { selectedVideoVersion: null });
        addFeedback(db, {
          jobId,
          target: 'video',
          versionBefore: job.currentVideoVersion,
          text: fb.text,
          action: isRevise ? 'revise' : 'regenerate',
        });
        addJobEvent(
          db,
          jobId,
          isRevise ? 'video_changes_requested' : 'video_regenerate_requested',
          isRevise ? 'Changes requested for the video; re-planning.' : 'Video regeneration requested; re-planning.',
        );
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'rerender_video': {
        if (job.state !== 'awaiting_video_review') return invalidState();
        if (!transitionJob(db, jobId, 'awaiting_video_review', 'rendering')) return invalidState();
        updateJob(db, jobId, { selectedVideoVersion: null });
        addJobEvent(
          db,
          jobId,
          'video_rerender_requested',
          'Re-rendering the video with the current plan, voiceover and captions.',
        );
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'save_captions': {
        if (!CAPTION_EDITABLE_STATES.includes(job.state)) return invalidState();
        if (!getLatestVersion(db, jobId, 'captions') && listAssets(db, jobId, 'transcript').length === 0) {
          return fail('invalid_input', 'Captions are not ready yet. Edit them once the transcript is ready.');
        }
        const parsed = captionTrackSchema.safeParse(action.captions);
        if (!parsed.success) return fail('invalid_input', 'Captions are not valid.');
        const cues = normalizeCaptionCues(parsed.data.cues);
        if (cues.length === 0) return fail('invalid_input', 'Captions need at least one non-empty line.');
        addVersion(db, {
          jobId,
          kind: 'captions',
          payload: {
            ...(parsed.data.language ? { language: parsed.data.language } : {}),
            cues,
          },
          createdBy: 'owner_edit',
        });
        addJobEvent(db, jobId, 'captions_saved', 'Caption edits saved.');
        if (job.state === 'awaiting_video_review') {
          if (!transitionJob(db, jobId, 'awaiting_video_review', 'rendering')) return invalidState();
          updateJob(db, jobId, { selectedVideoVersion: null });
          addJobEvent(db, jobId, 'captions_rerender_requested', 'Captions changed; re-rendering the video.');
        }
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'approve_metadata': {
        if (job.state !== 'awaiting_metadata_review') return invalidState();
        if (!transitionJob(db, jobId, 'awaiting_metadata_review', 'awaiting_upload_approval')) return invalidState();
        addJobEvent(db, jobId, 'metadata_approved', 'Metadata approved; ready to publish.');
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'request_metadata_changes':
      case 'regenerate_metadata': {
        if (job.state !== 'awaiting_metadata_review') return invalidState();
        const fb = normalizeFeedback(action.feedback ?? '', action.type === 'request_metadata_changes');
        if (!fb.ok) return fail('invalid_input', fb.message);
        const isRevise = action.type === 'request_metadata_changes';
        if (!transitionJob(db, jobId, 'awaiting_metadata_review', 'generating_metadata')) return invalidState();
        addFeedback(db, {
          jobId,
          target: 'metadata',
          versionBefore: job.currentVideoVersion,
          text: fb.text,
          action: isRevise ? 'revise' : 'regenerate',
        });
        addJobEvent(
          db,
          jobId,
          isRevise ? 'metadata_changes_requested' : 'metadata_regenerate_requested',
          isRevise ? 'Changes requested for the metadata; regenerating.' : 'Metadata regeneration requested.',
        );
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'save_metadata': {
        if (job.state !== 'awaiting_metadata_review') return invalidState();
        const parsed = metadataSchemaFor(action.platform).safeParse(action.metadata);
        if (!parsed.success) return fail('invalid_input', 'Metadata is invalid for the selected platform.');
        addVersion(db, {
          jobId,
          kind: 'metadata',
          target: action.platform,
          payload: humanizeDeep(parsed.data),
          createdBy: 'owner_edit',
        });
        addJobEvent(db, jobId, 'metadata_saved', `Saved edited ${action.platform} metadata.`);
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'complete': {
        if (job.state !== 'awaiting_upload_approval') return invalidState();
        if (!transitionJob(db, jobId, 'awaiting_upload_approval', 'completed')) return invalidState();
        addJobEvent(db, jobId, 'completed', 'Job marked complete.');
        return { ok: true, job: getJob(db, jobId)! };
      }
      case 'cancel': {
        if (isProcessingState(job.state)) {
          // With no live worker nothing would ever observe the flag, so the job would
          // stay "processing" forever. Cancel it immediately in that case.
          if (!isWorkerAlive(db) && transitionJob(db, jobId, job.state, 'cancelled')) {
            addJobEvent(db, jobId, 'cancelled', 'Job cancelled (no worker was running).');
            return { ok: true, job: getJob(db, jobId)! };
          }
          updateJob(db, jobId, { cancelRequested: true });
          addJobEvent(db, jobId, 'cancel_requested', 'Cancellation requested.');
          return { ok: true, job: getJob(db, jobId)! };
        }
        if (CANCELLABLE_AWAITING.includes(job.state)) {
          if (!transitionJob(db, jobId, job.state, 'cancelled')) return invalidState();
          addJobEvent(db, jobId, 'cancelled', 'Job cancelled.');
          return { ok: true, job: getJob(db, jobId)! };
        }
        return invalidState();
      }
      case 'retry': {
        if (job.state !== 'failed' || !job.errorState || !isProcessingState(job.errorState)) {
          return invalidState();
        }
        if (
          !transitionJob(db, jobId, 'failed', job.errorState, {
            error: null,
            errorState: null,
            cancelRequested: false,
          })
        ) {
          return invalidState();
        }
        addJobEvent(db, jobId, 'retry_requested', `Retrying job from ${job.errorState}.`);
        return { ok: true, job: getJob(db, jobId)! };
      }
      default:
        return fail('invalid_input', 'Unknown action.');
    }
  });
  return run.immediate();
}
