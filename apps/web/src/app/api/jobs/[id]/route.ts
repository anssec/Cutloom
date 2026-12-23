import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import {
  deleteJobPermanently,
  getJob,
  isWorkerAlive,
  listAssets,
  listFeedback,
  listJobEvents,
  listVersions,
} from '@video-workflow/core/db';
import {
  buildCaptionTrack,
  cleanDisplayDeep,
  isProcessingState,
  transcriptSchema,
} from '@video-workflow/core/domain';
import { jsonError, withApiErrors } from '@/lib/api';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { dataDir, resolveStoredPath } from '@/lib/paths';

export const runtime = 'nodejs';

export const GET = withApiErrors(async (
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  const { id } = await ctx.params;
  const db = getDb();
  const job = getJob(db, id);
  if (!job) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const versions = listVersions(db, id).map((version) => {
    if (version.kind === 'video' && version.payload && typeof version.payload === 'object') {
      const assetId = (version.payload as { assetId?: unknown }).assetId;
      if (typeof assetId === 'string') {
        return { ...version, mediaUrl: `/api/jobs/${id}/media/${assetId}` };
      }
    }
    return version;
  });

  const assets = listAssets(db, id);
  const hasCaptionVersion = versions.some((version) => version.kind === 'captions');
  let derivedCaptions: ReturnType<typeof buildCaptionTrack> | null = null;
  if (!hasCaptionVersion) {
    // Jobs created before caption tracks were stored still get an editable caption editor.
    const transcriptAsset = assets.filter((asset) => asset.kind === 'transcript').at(-1);
    const transcriptPath = transcriptAsset ? resolveStoredPath(transcriptAsset.path) : null;
    if (transcriptPath && existsSync(transcriptPath)) {
      try {
        const transcript = transcriptSchema.parse(JSON.parse(readFileSync(transcriptPath, 'utf8')));
        const track = buildCaptionTrack(transcript);
        if (track.cues.length > 0) derivedCaptions = track;
      } catch {
        derivedCaptions = null;
      }
    }
  }

  return NextResponse.json(
    cleanDisplayDeep({
      job,
      events: listJobEvents(db, id),
      feedback: listFeedback(db, id),
      assets,
      versions,
      ...(derivedCaptions ? { derivedCaptions } : {}),
      // Lets the UI offer a force-delete for jobs stuck in a processing state
      // because the worker died mid-step.
      workerAlive: isWorkerAlive(db),
    }),
  );
});

export const DELETE = withApiErrors(async (
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  const { id } = await ctx.params;
  const db = getDb();
  const job = getJob(db, id);
  if (!job) return jsonError(404, 'not_found', 'This job no longer exists.');

  // `?force=1` lets the user remove a job whose worker died mid-step (it would
  // otherwise stay "processing" forever). It is only honoured while no worker
  // heartbeat is recent, so a live render is never pulled out from under itself.
  const force = new URL(request.url).searchParams.get('force') === '1';
  if (isProcessingState(job.state)) {
    // Distinguish "a worker is really rendering this" (409 worker_running, never
    // force-deletable) from "the job is stuck because the worker is gone"
    // (409 job_processing, which the UI offers to delete anyway).
    if (isWorkerAlive(db)) {
      return jsonError(
        409,
        'worker_running',
        job.cancelRequested
          ? 'The worker is stopping this job right now. Try deleting again in a few seconds.'
          : 'The worker is still processing this job. Cancel it, wait for it to stop, then delete it.',
      );
    }
    if (!force) {
      return jsonError(
        409,
        'job_processing',
        'This job is stuck in a running state. Delete it anyway?',
      );
    }
  }

  const result = deleteJobPermanently(db, id, { force });
  if (!result.ok) {
    if (result.code === 'not_found') return jsonError(404, 'not_found', 'This job no longer exists.');
    return jsonError(
      409,
      'job_processing',
      'Cancel the running job first, wait for it to stop, then delete it.',
    );
  }

  // Remove job media only after the database row is gone, and only inside the jobs directory.
  const warnings: string[] = [];
  const jobsRoot = path.resolve(dataDir(), 'jobs');
  const jobDir = path.resolve(jobsRoot, id);
  if (jobDir.startsWith(`${jobsRoot}${path.sep}`)) {
    await rm(jobDir, { recursive: true, force: true }).catch(() => warnings.push('job files'));
  }
  if ('uploadId' in job.input && /^[A-Za-z0-9-]+$/.test(job.input.uploadId)) {
    const uploadsRoot = path.resolve(dataDir(), 'uploads');
    const uploadPath = path.resolve(uploadsRoot, job.input.uploadId);
    if (uploadPath.startsWith(`${uploadsRoot}${path.sep}`)) {
      const removed = await rm(uploadPath, { force: true }).then(
        () => true,
        () => false,
      );
      await rm(`${uploadPath}.json`, { force: true }).catch(() => undefined);
      if (!removed) warnings.push('uploaded file');
    }
  }
  return NextResponse.json(warnings.length > 0 ? { ok: true, warnings } : { ok: true });
});
