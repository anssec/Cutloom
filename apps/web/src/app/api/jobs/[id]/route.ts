import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { deleteJobPermanently, getJob, listAssets, listFeedback, listJobEvents, listVersions } from '@video-workflow/core/db';
import {
  buildCaptionTrack,
  cleanDisplayDeep,
  isProcessingState,
  transcriptSchema,
} from '@video-workflow/core/domain';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { dataDir, resolveStoredPath } from '@/lib/paths';

export const runtime = 'nodejs';

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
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
    }),
  );
}

export async function DELETE(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  const { id } = await ctx.params;
  const db = getDb();
  const job = getJob(db, id);
  if (!job) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (isProcessingState(job.state)) {
    return NextResponse.json(
      { error: 'job_processing', message: 'Cancel the running job first, wait for it to stop, then delete it.' },
      { status: 409 },
    );
  }
  const result = deleteJobPermanently(db, id);
  if (!result.ok) {
    const status = result.code === 'not_found' ? 404 : 409;
    const error = result.code === 'not_found' ? 'not_found' : 'job_processing';
    return NextResponse.json({ error }, { status });
  }

  // Remove job media only after the database row is gone, and only inside the jobs directory.
  const jobsRoot = path.resolve(dataDir(), 'jobs');
  const jobDir = path.resolve(jobsRoot, id);
  if (jobDir.startsWith(`${jobsRoot}${path.sep}`)) {
    await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
  }
  if ('uploadId' in job.input && /^[A-Za-z0-9-]+$/.test(job.input.uploadId)) {
    const uploadsRoot = path.resolve(dataDir(), 'uploads');
    const uploadPath = path.resolve(uploadsRoot, job.input.uploadId);
    if (uploadPath.startsWith(`${uploadsRoot}${path.sep}`)) {
      await rm(uploadPath, { force: true }).catch(() => undefined);
      await rm(`${uploadPath}.json`, { force: true }).catch(() => undefined);
    }
  }
  return NextResponse.json({ ok: true });
}
