import { execFile } from 'node:child_process';

const UNIT_PREFIX = process.env.OPS_UNIT_PREFIX ?? 'video-workflow-';

export function unitFor(service) {
  return `${UNIT_PREFIX}${service}.service`;
}

function run(command, args, timeout = 30_000) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        status: error?.code ?? 0,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? error?.message ?? ''),
      });
    });
  });
}

function parseShow(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf('=');
    if (index === -1) continue;
    values[line.slice(0, index)] = line.slice(index + 1);
  }
  return values;
}

export async function nativeServiceStatus(service) {
  const unit = unitFor(service);
  const result = await run('systemctl', [
    '--user',
    'show',
    unit,
    '--property=LoadState,ActiveState,SubState,MainPID,ExecMainStartTimestamp,ExecMainExitTimestamp,ExecMainStatus',
    '--no-pager',
  ]);
  if (!result.ok) {
    return { service, found: false, state: 'missing', running: false, error: result.stderr.trim() };
  }
  const values = parseShow(result.stdout);
  const found = values.LoadState && values.LoadState !== 'not-found';
  const active = values.ActiveState ?? 'unknown';
  const running = active === 'active' || active === 'activating' || active === 'reloading';
  return {
    service,
    found: Boolean(found),
    unit,
    id: values.MainPID && values.MainPID !== '0' ? `pid:${values.MainPID}` : null,
    name: unit,
    state: active,
    subState: values.SubState ?? null,
    running,
    startedAt: values.ExecMainStartTimestamp || null,
    finishedAt: values.ExecMainExitTimestamp || null,
    exitCode: values.ExecMainStatus !== undefined && values.ExecMainStatus !== '' ? Number(values.ExecMainStatus) : null,
  };
}

export async function nativeAction(service, action) {
  const unit = unitFor(service);
  const verb = action === 'restart' ? 'restart' : action === 'stop' ? 'stop' : action === 'start' ? 'start' : null;
  if (!verb) return { ok: false, error: 'invalid_action' };
  const result = await run('systemctl', ['--user', verb, unit], 60_000);
  if (!result.ok) {
    return { ok: false, stderr: result.stderr.trim() };
  }
  return { ok: true, service, action };
}

export async function nativeLogs(service, tail) {
  const unit = unitFor(service);
  const result = await run(
    'journalctl',
    ['--user', '-u', unit, '-n', String(tail), '--no-pager', '-o', 'cat'],
    30_000,
  );
  if (!result.ok) return { ok: false, error: 'journal_unavailable', stderr: result.stderr.trim() };
  return { ok: true, logs: result.stdout };
}

export async function nativeProcessInfo() {
  const result = await run('systemctl', ['--user', 'is-system-running'], 10_000);
  return { backend: 'systemd-user', manager: result.stdout.trim() || 'unknown' };
}
