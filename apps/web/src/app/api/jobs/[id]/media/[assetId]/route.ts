import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { getAsset, getJob } from '@video-workflow/core/db';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { resolveStoredPath } from '@/lib/paths';
import { withApiErrors } from '@/lib/api';

export const runtime = 'nodejs';

const CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function notFound(): Response {
  return Response.json({ error: 'not_found' }, { status: 404 });
}

function rangeNotSatisfiable(size: number): Response {
  return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
}

export const GET = withApiErrors(async (
  request: Request,
  ctx: { params: Promise<{ id: string; assetId: string }> },
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();
  const { id, assetId } = await ctx.params;
  const db = getDb();
  if (!getJob(db, id)) return notFound();
  const asset = getAsset(db, assetId);
  if (!asset || asset.jobId !== id) return notFound();

  const filePath = resolveStoredPath(asset.path);
  if (!filePath) return notFound();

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

  const lowerPath = filePath.toLowerCase();
  const contentType =
    CONTENT_TYPES[Object.keys(CONTENT_TYPES).find((ext) => lowerPath.endsWith(ext)) ?? ''] ??
    'application/octet-stream';
  const headers = new Headers({
    'content-type': contentType,
    'content-length': String(end - start + 1),
    'accept-ranges': 'bytes',
  });
  if (status === 206) headers.set('content-range', `bytes ${start}-${end}/${size}`);
  if (new URL(request.url).searchParams.get('download') === '1') {
    const downloadName = path.basename(filePath).replace(/["\r\n]/g, '_') || 'download';
    headers.set('content-disposition', `attachment; filename="${downloadName}"`);
  }

  const nodeStream = createReadStream(filePath, { start, end });
  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
  return new Response(webStream, { status, headers });
});
