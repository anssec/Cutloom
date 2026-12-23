import { createWriteStream, mkdirSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getOwnerFromRequest, unauthorizedJson } from '@/lib/auth';
import { maxUploadBytes, uploadsDir } from '@/lib/paths';
import { withApiErrors } from '@/lib/api';

export const runtime = 'nodejs';

const ALLOWED_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi']);

function json(body: unknown, status: number): Response {
  return Response.json(body, { status });
}

export const POST = withApiErrors(async (
  request: Request
): Promise<Response> => {
  if (!getOwnerFromRequest(request)) return unauthorizedJson();

  const rawName = request.headers.get('x-file-name');
  if (!rawName || !rawName.trim()) return json({ error: 'missing_file_name' }, 400);
  let decodedName: string;
  try {
    decodedName = decodeURIComponent(rawName.trim());
  } catch {
    return json({ error: 'missing_file_name' }, 400);
  }
  const fileName = path.basename(decodedName).slice(0, 255);
  if (!fileName || fileName === '.' || fileName === '..') return json({ error: 'missing_file_name' }, 400);
  if (!ALLOWED_EXTENSIONS.has(path.extname(fileName).toLowerCase())) {
    return json({ error: 'unsupported_file_type' }, 415);
  }
  if (!request.body) return json({ error: 'empty_file' }, 400);

  const dir = uploadsDir();
  mkdirSync(dir, { recursive: true });
  const uploadId = randomUUID();
  const partPath = path.join(dir, `${uploadId}.part`);
  const finalPath = path.join(dir, uploadId);
  const sidecarPath = path.join(dir, `${uploadId}.json`);
  const limit = maxUploadBytes();
  const contentType = request.headers.get('content-type') || 'application/octet-stream';

  let size = 0;
  let overLimit = false;
  const source = Readable.fromWeb(request.body as import('node:stream/web').ReadableStream);
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > limit) {
        overLimit = true;
        callback(new Error('file_too_large'));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(source, counter, createWriteStream(partPath, { flags: 'wx' }));
    if (overLimit) {
      await rm(partPath, { force: true });
      return json({ error: 'file_too_large' }, 413);
    }
    if (size === 0) {
      await rm(partPath, { force: true });
      return json({ error: 'empty_file' }, 400);
    }
    await rename(partPath, finalPath);
    await writeFile(
      sidecarPath,
      JSON.stringify({ id: uploadId, fileName, size, contentType, createdAt: new Date().toISOString() }),
    );
    return json({ uploadId, fileName, size }, 201);
  } catch {
    await Promise.all([
      rm(partPath, { force: true }),
      rm(finalPath, { force: true }),
      rm(sidecarPath, { force: true }),
    ]);
    return json({ error: overLimit ? 'file_too_large' : 'upload_failed' }, overLimit ? 413 : 500);
  }
});
