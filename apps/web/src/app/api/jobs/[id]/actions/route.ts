import { NextResponse } from 'next/server';
import { z } from 'zod';
import { performJobAction, type JobAction } from '@video-workflow/core/services';
import { cleanDisplayDeep } from '@video-workflow/core/domain';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { withApiErrors } from '@/lib/api';

export const runtime = 'nodejs';

const actionBodySchema = z.object({
  action: z.enum([
    'select_subtopic',
    'regenerate_subtopics',
    'approve_script',
    'request_script_changes',
    'regenerate_script',
    'save_script',
    'approve_video',
    'request_video_changes',
    'regenerate_video',
    'rerender_video',
    'save_captions',
    'approve_metadata',
    'request_metadata_changes',
    'regenerate_metadata',
    'save_metadata',
    'complete',
    'cancel',
    'retry',
  ]),
  feedback: z.string().optional(),
  clipNumber: z.number().int().optional(),
  subtopicIndex: z.number().int().optional(),
  script: z.unknown().optional(),
  captions: z.unknown().optional(),
  platform: z.enum(['youtube', 'instagram']).optional(),
  metadata: z.unknown().optional(),
});

function toJobAction(data: z.infer<typeof actionBodySchema>): JobAction | null {
  switch (data.action) {
    case 'select_subtopic':
      if (data.subtopicIndex === undefined) return null;
      return { type: 'select_subtopic', subtopicIndex: data.subtopicIndex };
    case 'regenerate_subtopics':
      return { type: 'regenerate_subtopics' };
    case 'approve_script':
      return { type: 'approve_script' };
    case 'request_script_changes':
      return { type: 'request_script_changes', feedback: data.feedback ?? '' };
    case 'regenerate_script':
      return { type: 'regenerate_script', ...(data.feedback !== undefined ? { feedback: data.feedback } : {}) };
    case 'save_script':
      return { type: 'save_script', script: data.script };
    case 'approve_video':
      return { type: 'approve_video', ...(data.clipNumber !== undefined ? { clipNumber: data.clipNumber } : {}) };
    case 'request_video_changes':
      return { type: 'request_video_changes', feedback: data.feedback ?? '' };
    case 'regenerate_video':
      return { type: 'regenerate_video', ...(data.feedback !== undefined ? { feedback: data.feedback } : {}) };
    case 'rerender_video':
      return { type: 'rerender_video' };
    case 'save_captions':
      return { type: 'save_captions', captions: data.captions };
    case 'approve_metadata':
      return { type: 'approve_metadata' };
    case 'request_metadata_changes':
      return { type: 'request_metadata_changes', feedback: data.feedback ?? '' };
    case 'regenerate_metadata':
      return { type: 'regenerate_metadata', ...(data.feedback !== undefined ? { feedback: data.feedback } : {}) };
    case 'save_metadata':
      if (!data.platform) return null;
      return { type: 'save_metadata', platform: data.platform, metadata: data.metadata };
    case 'complete':
      return { type: 'complete' };
    case 'cancel':
      return { type: 'cancel' };
    case 'retry':
      return { type: 'retry' };
  }
}

const STATUS_BY_CODE: Record<string, number> = {
  not_found: 404,
  invalid_state: 409,
  invalid_input: 400,
};

export const POST = withApiErrors(async (
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  const parsed = actionBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const action = toJobAction(parsed.data);
  if (!action) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const { id } = await ctx.params;
  const result = performJobAction(getDb(), id, action);
  if (result.ok) return NextResponse.json(cleanDisplayDeep({ job: result.job }));
  return NextResponse.json(
    { error: result.code, message: result.message },
    { status: STATUS_BY_CODE[result.code] ?? 400 },
  );
});
