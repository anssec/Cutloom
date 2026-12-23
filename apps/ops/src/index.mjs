import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { EDITABLE_ENV, maskEnvValues, parseEnvValues, tokenMatches, updateEnvText } from './lib.mjs';
import { nativeAction, nativeLogs, nativeProcessInfo, nativeServiceStatus } from './native.mjs';

const PORT = Number(process.env.OPS_PORT ?? 4100);
// The sidecar controls systemd services, so it only ever listens on loopback:
// the web app proxies to it (OPS_URL=http://127.0.0.1:4100).
const HOST = process.env.OPS_HOST ?? '127.0.0.1';
// Defaults resolve from the repo root (apps/ops/src -> ../../..) so nothing is
// pinned to one machine; deploy/native-install.sh still sets them explicitly.
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const TOKEN = process.env.OPS_TOKEN ?? '';
const ENV_FILE = process.env.ENV_FILE ?? path.join(REPO_ROOT, '.env');
const DATA_DIR = process.env.DATA_DIR ?? path.join(REPO_ROOT, 'data');
const MAX_BODY = 64 * 1024;

if (TOKEN.length < 16) {
  console.error('OPS_TOKEN must be set to at least 16 characters');
  process.exit(1);
}

class HttpError extends Error {
  constructor(status, code, message = '') {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'invalid_json'));
      }
    });
    req.on('error', () => reject(new HttpError(400, 'invalid_body')));
  });
}

async function serviceStatus(service) {
  return nativeServiceStatus(service);
}

function diskStats() {
  try {
    const stats = fs.statfsSync(DATA_DIR);
    const bsize = Number(stats.bsize);
    return {
      path: DATA_DIR,
      totalBytes: Number(stats.blocks) * bsize,
      freeBytes: Number(stats.bavail) * bsize,
    };
  } catch {
    return null;
  }
}

function readEnvText() {
  try {
    return fs.readFileSync(ENV_FILE, 'utf8');
  } catch {
    return '';
  }
}

function writeEnvText(text) {
  const dir = path.dirname(ENV_FILE);
  fs.mkdirSync(dir, { recursive: true });
  let existing = null;
  try {
    existing = fs.statSync(ENV_FILE);
  } catch {
    existing = null;
  }
  const mode = existing ? existing.mode & 0o777 : 0o600;
  const temp = path.join(dir, `.env.tmp-${process.pid}-${Date.now()}`);
  fs.writeFileSync(temp, text, { mode });
  if (existing) {
    try {
      fs.chownSync(temp, existing.uid, existing.gid);
    } catch {
      // Running without permission to chown; keep current ownership.
    }
  }
  fs.chmodSync(temp, mode);
  fs.renameSync(temp, ENV_FILE);
}

async function runServiceAction(service, action) {
  const result = await nativeAction(service, action);
  if (!result.ok) {
    throw new HttpError(502, 'service_action_failed', result.stderr || 'systemctl failed');
  }
  return result;
}

async function handle(req, res) {
  if (!tokenMatches(req.headers.authorization, TOKEN)) {
    send(res, 401, { error: 'unauthorized' });
    return;
  }
  const url = new URL(req.url ?? '/', 'http://ops.local');
  const pathname = url.pathname;
  const method = req.method ?? 'GET';

  if (pathname === '/health' && method === 'GET') {
    send(res, 200, { ok: true });
    return;
  }

  if (pathname === '/status' && method === 'GET') {
    const [web, worker] = await Promise.all([serviceStatus('web'), serviceStatus('worker')]);
    send(res, 200, {
      ok: true,
      backend: 'native',
      project: 'native',
      services: { web, worker },
      disk: diskStats(),
      manager: await nativeProcessInfo(),
      now: new Date().toISOString(),
    });
    return;
  }

  if (pathname === '/env') {
    if (method === 'GET') {
      const values = parseEnvValues(readEnvText());
      send(res, 200, {
        ok: true,
        file: ENV_FILE,
        editableKeys: Object.keys(EDITABLE_ENV),
        values: maskEnvValues(values),
        restartRequired: false,
      });
      return;
    }
    if (method === 'POST') {
      const body = await readJson(req);
      try {
        const next = updateEnvText(readEnvText(), body?.changes);
        writeEnvText(next);
      } catch (error) {
        throw new HttpError(400, 'invalid_input', error instanceof Error ? error.message : 'invalid changes');
      }
      const changedKeys = body?.changes && typeof body.changes === 'object' ? Object.keys(body.changes) : [];
      send(res, 200, { ok: true, changedKeys, restartRequired: changedKeys.length > 0 });
      return;
    }
    throw new HttpError(405, 'method_not_allowed');
  }

  if (pathname === '/logs' && method === 'GET') {
    const service = url.searchParams.get('service');
    if (service !== 'web' && service !== 'worker') throw new HttpError(400, 'invalid_service');
    const tailRaw = Number(url.searchParams.get('tail') ?? 200);
    const tail = Number.isInteger(tailRaw) ? Math.min(2000, Math.max(1, tailRaw)) : 200;
    const native = await nativeLogs(service, tail);
    if (!native.ok) throw new HttpError(502, native.error ?? 'logs_unavailable', native.stderr ?? '');
    let logs = native.logs;
    if (logs.length > 300_000) logs = logs.slice(-300_000);
    send(res, 200, { ok: true, service, tail, logs });
    return;
  }

  const actionMatch = /^\/containers\/(web|worker)\/(restart|stop|start)$/.exec(pathname);
  if (actionMatch) {
    if (method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    const service = actionMatch[1];
    const action = actionMatch[2];
    if (service === 'web' && action !== 'restart') {
      throw new HttpError(400, 'web_control_restricted', 'Stopping or starting the web service would make this dashboard unreachable; use systemctl --user on the server.');
    }
    const body = await readJson(req);
    const delayRaw = body?.delayMs ?? 0;
    const delayMs = Number.isInteger(delayRaw) ? Math.min(10_000, Math.max(0, delayRaw)) : 0;
    if (delayMs > 0) {
      send(res, 200, { ok: true, service, action, scheduled: true, delayMs });
      setTimeout(() => {
        runServiceAction(service, action).catch((error) => console.error('scheduled action failed', error));
      }, delayMs);
      return;
    }
    send(res, 200, await runServiceAction(service, action));
    return;
  }

  throw new HttpError(404, 'not_found');
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (error) {
    if (error instanceof HttpError) {
      send(res, error.status, { error: error.code, message: error.message });
    } else {
      console.error('ops error', error);
      send(res, 500, { error: 'internal_error' });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ops agent listening on ${HOST}:${PORT}`);
});
