import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  demuxDockerLogs,
  EDITABLE_ENV,
  maskEnvValues,
  parseEnvValues,
  tokenMatches,
  updateEnvText,
} from './lib.mjs';
import { nativeAction, nativeLogs, nativeProcessInfo, nativeServiceStatus } from './native.mjs';

const PORT = Number(process.env.OPS_PORT ?? 4100);
const TOKEN = process.env.OPS_TOKEN ?? '';
const ENV_FILE = process.env.ENV_FILE ?? '/project/.env';
const DATA_DIR = process.env.DATA_DIR ?? '/data';
const DOCKER_SOCKET = process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';
// 'docker' drives containers over the Docker socket (Compose); 'native' drives
// systemd --user units (bare-metal install).
const BACKEND = process.env.OPS_BACKEND === 'native' ? 'native' : 'docker';
const MAX_BODY = 64 * 1024;

if (TOKEN.length < 16) {
  console.error('OPS_TOKEN must be set to at least 16 characters');
  process.exit(1);
}

let project = process.env.OPS_PROJECT ?? '';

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

function dockerRequest(method, apiPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: DOCKER_SOCKET, method, path: apiPath, headers: { Host: 'localhost' } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 500, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', (error) => reject(new HttpError(502, 'docker_unavailable', error.message)));
    req.setTimeout(30_000, () => req.destroy(new Error('Docker request timed out')));
    req.end();
  });
}

async function dockerJson(method, apiPath) {
  const response = await dockerRequest(method, apiPath);
  let body = null;
  try {
    body = JSON.parse(response.body.toString('utf8') || 'null');
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

async function resolveProject() {
  if (project) return project;
  try {
    const self = await dockerJson('GET', `/containers/${encodeURIComponent(process.env.HOSTNAME ?? '')}/json`);
    const label = self.body?.Config?.Labels?.['com.docker.compose.project'];
    if (typeof label === 'string' && label) project = label;
  } catch {
    // Fall through to the default project name.
  }
  return project || 'video-workflow';
}

async function findContainer(service) {
  const name = await resolveProject();
  const filters = encodeURIComponent(
    JSON.stringify({
      label: [`com.docker.compose.project=${name}`, `com.docker.compose.service=${service}`],
    }),
  );
  const list = await dockerJson('GET', `/containers/json?all=1&filters=${filters}`);
  if (list.status !== 200) throw new HttpError(502, 'docker_error', `Docker returned HTTP ${list.status}`);
  if (!Array.isArray(list.body) || list.body.length === 0) return null;
  const container = list.body[0];
  const inspect = await dockerJson('GET', `/containers/${container.Id}/json`);
  const state = inspect.body?.State ?? {};
  return {
    id: container.Id,
    shortId: String(container.Id).slice(0, 12),
    name: String(container.Names?.[0] ?? '').replace(/^\//, ''),
    state: state.Status ?? container.State ?? 'unknown',
    running: Boolean(state.Running),
    startedAt: state.StartedAt ?? null,
    finishedAt: state.FinishedAt ?? null,
    exitCode: state.ExitCode ?? null,
  };
}

async function serviceStatus(service) {
  if (BACKEND === 'native') {
    return nativeServiceStatus(service);
  }
  const container = await findContainer(service);
  if (!container) return { service, found: false, state: 'missing', running: false };
  return {
    service,
    found: true,
    id: container.shortId,
    name: container.name,
    state: container.state,
    running: container.running,
    startedAt: container.startedAt,
    finishedAt: container.finishedAt,
    exitCode: container.exitCode,
  };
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
      // Running without permission to chown; keep root ownership.
    }
  }
  fs.chmodSync(temp, mode);
  fs.renameSync(temp, ENV_FILE);
}

async function runContainerAction(service, action) {
  if (BACKEND === 'native') {
    const result = await nativeAction(service, action);
    if (!result.ok) {
      throw new HttpError(502, 'service_action_failed', result.stderr || 'systemctl failed');
    }
    return result;
  }
  const container = await findContainer(service);
  if (!container) throw new HttpError(404, 'container_not_found');
  const id = encodeURIComponent(container.id);
  let apiPath;
  if (action === 'restart') apiPath = `/containers/${id}/restart?t=10`;
  else if (action === 'stop') apiPath = `/containers/${id}/stop?t=10`;
  else if (action === 'start') apiPath = `/containers/${id}/start`;
  else throw new HttpError(400, 'invalid_action');
  const response = await dockerRequest('POST', apiPath);
  if (response.status < 200 || response.status >= 300) {
    throw new HttpError(502, 'docker_action_failed', `Docker returned HTTP ${response.status}`);
  }
  return { ok: true, service, action };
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
      backend: BACKEND,
      project: BACKEND === 'native' ? 'native' : await resolveProject(),
      services: { web, worker },
      disk: diskStats(),
      ...(BACKEND === 'native' ? { manager: await nativeProcessInfo() } : {}),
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
    if (BACKEND === 'native') {
      const native = await nativeLogs(service, tail);
      if (!native.ok) throw new HttpError(502, native.error ?? 'logs_unavailable', native.stderr ?? '');
      let logs = native.logs;
      if (logs.length > 300_000) logs = logs.slice(-300_000);
      send(res, 200, { ok: true, service, tail, logs });
      return;
    }
    const container = await findContainer(service);
    if (!container) throw new HttpError(404, 'container_not_found');
    const response = await dockerRequest(
      'GET',
      `/containers/${encodeURIComponent(container.id)}/logs?stdout=1&stderr=1&tail=${tail}`,
    );
    if (response.status !== 200) throw new HttpError(502, 'docker_error', `Docker returned HTTP ${response.status}`);
    let logs = demuxDockerLogs(response.body);
    if (logs.length > 300_000) logs = logs.slice(-300_000);
    send(res, 200, { ok: true, service, tail, logs });
    return;
  }

  const containerMatch = /^\/containers\/(web|worker)\/(restart|stop|start)$/.exec(pathname);
  if (containerMatch) {
    if (method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    const service = containerMatch[1];
    const action = containerMatch[2];
    if (service === 'web' && action !== 'restart') {
      throw new HttpError(400, 'web_control_restricted', 'Stopping or starting the web service would make this dashboard unreachable; use SSH on the server.');
    }
    const body = await readJson(req);
    const delayRaw = body?.delayMs ?? 0;
    const delayMs = Number.isInteger(delayRaw) ? Math.min(10_000, Math.max(0, delayRaw)) : 0;
    if (delayMs > 0) {
      send(res, 200, { ok: true, service, action, scheduled: true, delayMs });
      setTimeout(() => {
        runContainerAction(service, action).catch((error) => console.error('scheduled action failed', error));
      }, delayMs);
      return;
    }
    send(res, 200, await runContainerAction(service, action));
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

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ops agent listening on port ${PORT}`);
});
