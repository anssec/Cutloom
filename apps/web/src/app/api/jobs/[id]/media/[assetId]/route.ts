import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { getAsset, getJob } from '@video-workflow/core/db';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { dataDir } from '@/lib/paths';

export const runtime = 'nodejs';

function notFound(): Response {
  return Response.json({ error: 'not_found' }, { status: 404 });
}

function rangeNotSatisfiable(size: number): Response {
  return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
}

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string; assetId: string }> },
): Promise<Response> {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  const { id, assetId } = await ctx.params;
  const db = getDb();
  if (!getJob(db, id)) return notFound();
  const asset = getAsset(db, assetId);
  if (!asset || asset.jobId !== id) return notFound();

  const root = path.resolve(dataDir());
  const filePath = path.resolve(asset.path);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) return notFound();

  let size: number;
  try {
    const stats = statSync(filePath);
    if (!stats.isFile()) return notFound();
    size = stats.size;
  } catch {
    return notFound();
  }

  const rangeHeader = request.headers.get('range');
  let status = 200;
  let start = 0;
  let end = size - 1;

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) return rangeNotSatisfiable(size);
    const [, startStr, endStr] = match;
    if (startStr === '' && endStr === '') return rangeNotSatisfiable(size);
    if (startStr === '') {
      const suffix = Number(endStr);
      if (!Number.isFinite(suffix) || suffix <= 0) return rangeNotSatisfiable(size);
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else {
      start = Number(startStr);
      end = endStr === '' ? size - 1 : Math.min(Number(endStr), size - 1);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      return rangeNotSatisfiable(size);
    }
    status = 206;
  }

  if (size === 0) {
    return new Response(new Uint8Array(0), {
      status: 200,
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': '0',
        'accept-ranges': 'bytes',
      },
    });
  }

  const headers = new Headers({
    'content-type': filePath.toLowerCase().endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream',
    'content-length': String(end - start + 1),
    'accept-ranges': 'bytes',
  });
  if (status === 206) headers.set('content-range', `bytes ${start}-${end}/${size}`);
  if (new URL(request.url).searchParams.get('download') === '1') {
    headers.set('content-disposition', 'attachment; filename="video.mp4"');
  }

  const nodeStream = createReadStream(filePath, { start, end });
  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
  return new Response(webStream, { status, headers });
}
