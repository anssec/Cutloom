import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createJob, listJobs } from '@video-workflow/core/db';
import { cleanDisplayDeep, isAllowedSourceUrl } from '@video-workflow/core/domain';
import { TARGET_DURATION, TOPIC_ANIMATED_STYLES, type JobFormat } from '@video-workflow/core/domain';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { uploadsDir } from '@/lib/paths';
import { withApiErrors } from '@/lib/api';

export const runtime = 'nodejs';

const jobBodySchema = z.object({
  mode: z.enum(['url', 'upload', 'topic']),
  format: z.enum(['short', 'long']),
  targetDurationSec: z.number().optional(),
  input: z.object({
    url: z.string().optional(),
    uploadId: z.string().optional(),
    topic: z.string().optional(),
    language: z.enum(['en', 'hi']).optional(),
    visualStyle: z.enum(['stock', 'animated']).optional(),
    animatedStyle: z.enum(TOPIC_ANIMATED_STYLES).optional(),
    proofread: z.boolean().optional(),
    tighten: z.boolean().optional(),
  }),
});

function json(body: unknown, status: number): Response {
  return NextResponse.json(body, { status });
}

export const POST = withApiErrors(async (
  request: Request
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_input' }, 400);
  }
  const parsed = jobBodySchema.safeParse(body);
  if (!parsed.success) return json({ error: 'invalid_input' }, 400);
  const { mode, format, input } = parsed.data;
  const limits = TARGET_DURATION[format];
  const targetDurationSec = parsed.data.targetDurationSec ?? limits.default;
  if (
    !Number.isInteger(targetDurationSec) ||
    targetDurationSec < limits.min ||
    targetDurationSec > limits.max
  ) {
    return json({ error: 'invalid_duration' }, 400);
  }

  if (mode === 'url') {
    if (!input.url || !isAllowedSourceUrl(input.url)) return json({ error: 'invalid_url' }, 400);
    const job = createJob(getDb(), {
      mode: 'url',
      format: format as JobFormat,
      targetDurationSec,
      input: { url: input.url, ...(input.tighten !== undefined ? { tighten: input.tighten } : {}) },
    });
    return json(cleanDisplayDeep({ job }), 201);
  }

  if (mode === 'upload') {
    const uploadId = input.uploadId;
    if (!uploadId || !/^[A-Za-z0-9-]+$/.test(uploadId)) return json({ error: 'upload_not_found' }, 400);
    const dir = uploadsDir();
    const filePath = path.join(dir, uploadId);
    if (!existsSync(filePath)) return json({ error: 'upload_not_found' }, 400);
    let sidecar: { id?: string; fileName?: string; size?: number };
    try {
      sidecar = JSON.parse(await readFile(path.join(dir, `${uploadId}.json`), 'utf8')) as typeof sidecar;
    } catch {
      return json({ error: 'upload_not_found' }, 400);
    }
    if (sidecar.id !== uploadId || typeof sidecar.fileName !== 'string' || typeof sidecar.size !== 'number' || sidecar.size <= 0) {
      return json({ error: 'upload_not_found' }, 400);
    }
    const job = createJob(getDb(), {
      mode: 'upload',
      format: format as JobFormat,
      targetDurationSec,
      input: { uploadId, fileName: sidecar.fileName, ...(input.tighten !== undefined ? { tighten: input.tighten } : {}) },
    });
    return json(cleanDisplayDeep({ job }), 201);
  }

  if (mode === 'topic') {
    const topic = input.topic?.trim() ?? '';
    if (topic.length < 3 || topic.length > 300) return json({ error: 'invalid_topic' }, 400);
    const job = createJob(getDb(), {
      mode: 'topic',
      format: format as JobFormat,
      targetDurationSec,
      input: {
        topic,
        ...(input.language ? { language: input.language } : {}),
        ...(input.visualStyle ? { visualStyle: input.visualStyle } : {}),
        ...(input.animatedStyle ? { animatedStyle: input.animatedStyle } : {}),
        ...(input.proofread !== undefined ? { proofread: input.proofread } : {}),
      },
    });
    return json(cleanDisplayDeep({ job }), 201);
  }

  return json({ error: 'invalid_mode' }, 400);
});

export const GET = withApiErrors(async (
  request: Request
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  return NextResponse.json(cleanDisplayDeep({ jobs: listJobs(getDb()) }));
});
