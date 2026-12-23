import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionToken, SESSION_COOKIE } from '@video-workflow/core/auth';
import { POST } from '../src/app/api/uploads/route';

const dirs: string[] = [];
let cookie = '';

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'vw-uploads-'));
  dirs.push(dir);
  process.env.DATA_DIR = dir;
  process.env.MAX_UPLOAD_MB = '2048';
  process.env.SESSION_SECRET = 's'.repeat(32);
  cookie = `${SESSION_COOKIE}=${createSessionToken(process.env.SESSION_SECRET)}`;
});

afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  delete process.env.MAX_UPLOAD_MB;
});

function uploadRequest(body: ArrayBuffer, fileName = 'clip.mp4', contentType = 'video/mp4'): Request {
  return new Request('http://localhost/api/uploads', {
    method: 'POST',
    headers: { cookie, 'x-file-name': fileName, 'content-type': contentType },
    body,
  });
}

describe('POST /api/uploads', () => {
  it('streams an upload to disk and writes a sidecar', async () => {
    const dataDir = process.env.DATA_DIR!;
    const res = await POST(uploadRequest(new ArrayBuffer(1024)));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { uploadId: string; fileName: string; size: number };
    expect(body.fileName).toBe('clip.mp4');
    expect(body.size).toBe(1024);
    expect(existsSync(join(dataDir, 'uploads', body.uploadId))).toBe(true);
    const sidecar = JSON.parse(readFileSync(join(dataDir, 'uploads', `${body.uploadId}.json`), 'utf8'));
    expect(sidecar).toMatchObject({ id: body.uploadId, fileName: 'clip.mp4', size: 1024, contentType: 'video/mp4' });
    expect(readdirSync(join(dataDir, 'uploads'))).toHaveLength(2);
  });

  it('rejects oversized uploads without leaving parts', async () => {
    const dataDir = process.env.DATA_DIR!;
    process.env.MAX_UPLOAD_MB = '0.01';
    const res = await POST(uploadRequest(new ArrayBuffer(20000)));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'file_too_large' });
    expect(readdirSync(join(dataDir, 'uploads'))).toEqual([]);
  });

  it('rejects unsupported extensions', async () => {
    const res = await POST(uploadRequest(new ArrayBuffer(10), 'notes.txt', 'text/plain'));
    expect(res.status).toBe(415);
  });

  it('rejects a missing file name and an empty file', async () => {
    const missingName = await POST(
      new Request('http://localhost/api/uploads', {
        method: 'POST',
        headers: { cookie, 'content-type': 'video/mp4' },
        body: new ArrayBuffer(10),
      }),
    );
    expect(missingName.status).toBe(400);
    expect(await missingName.json()).toEqual({ error: 'missing_file_name' });

    const empty = await POST(uploadRequest(new ArrayBuffer(0)));
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: 'empty_file' });
    expect(readdirSync(join(process.env.DATA_DIR!, 'uploads'))).toEqual([]);
  });

  it('requires auth', async () => {
    const res = await POST(new Request('http://localhost/api/uploads', { method: 'POST' }));
    expect(res.status).toBe(401);
  });

  it('falls back to the default limit when MAX_UPLOAD_MB is invalid', async () => {
    process.env.MAX_UPLOAD_MB = 'not-a-number';
    const res = await POST(uploadRequest(new ArrayBuffer(1024)));
    expect(res.status).toBe(201);
  });

  it('accepts percent-encoded non-Latin-1 file names', async () => {
    const res = await POST(uploadRequest(new ArrayBuffer(10), encodeURIComponent('वीडियो.mp4')));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { uploadId: string; fileName: string };
    expect(body.fileName).toBe('वीडियो.mp4');
    const sidecar = JSON.parse(readFileSync(join(process.env.DATA_DIR!, 'uploads', `${body.uploadId}.json`), 'utf8'));
    expect(sidecar.fileName).toBe('वीडियो.mp4');
  });

  it('cleans up when the request body errors mid-stream', async () => {
    const dataDir = process.env.DATA_DIR!;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8));
        controller.error(new Error('connection dropped'));
      },
    });
    const init = {
      method: 'POST',
      headers: { cookie, 'x-file-name': 'clip.mp4', 'content-type': 'video/mp4' },
      body: stream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' };
    const res = await POST(new Request('http://localhost/api/uploads', init));
    expect(res.status).toBe(500);
    expect(readdirSync(join(dataDir, 'uploads'))).toEqual([]);
  });
});
