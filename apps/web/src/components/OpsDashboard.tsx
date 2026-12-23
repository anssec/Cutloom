'use client';

import { useCallback, useEffect, useState } from 'react';

interface ServiceStatus {
  service: string;
  found: boolean;
  state: string;
  running: boolean;
  id?: string;
  name?: string;
  startedAt?: string | null;
  exitCode?: number | null;
}

interface EnvField {
  secret: boolean;
  value?: string;
  configured?: boolean;
  hint?: string;
}

interface EnvResponse {
  ok: boolean;
  values: Record<string, EnvField>;
  editableKeys: string[];
}

interface OpsStatus {
  ok: boolean;
  project: string;
  services: { web: ServiceStatus; worker: ServiceStatus };
  disk: { path: string; totalBytes: number; freeBytes: number } | null;
}

const LABELS: Record<string, string> = {
  DEEPSEEK_API_KEY: 'DeepSeek API key',
  DEEPSEEK_BASE_URL: 'DeepSeek base URL',
  DEEPSEEK_MODEL: 'DeepSeek model',
  WHISPER_MODEL: 'Whisper model',
  WORKER_POLL_MS: 'Worker poll interval (ms)',
  SHORT_CLIP_COUNT: 'Highlights per short/video source (1-5)',
  MAX_UPLOAD_MB: 'Max upload size (MB)',
  APP_BASE_URL: 'App base URL',
  COOKIE_SECURE: 'Secure cookies (true/false)',
  TOKENHARBOR_API_KEYS: 'TokenHarbor API keys (comma separated)',
  TOKENHARBOR_BASE_URL: 'TokenHarbor base URL',
  TOKENHARBOR_MODEL: 'TokenHarbor model',
  TOKENROUTER_API_KEYS: 'TokenRouter API keys (comma separated)',
  TOKENROUTER_BASE_URL: 'TokenRouter base URL',
  TOKENROUTER_MODEL: 'TokenRouter model',
  ANTIGRAVITY_CLI: 'Antigravity CLI path',
  ANTIGRAVITY_MODEL: 'Antigravity model (optional)',
  VOICE_REFERENCE: 'English voice profile path',
  VOICE_REFERENCE_HI: 'Hindi/Hinglish voice profile path',
};

const HIDDEN_ENV = new Set(['APP_PASSWORD_HASH', 'SESSION_SECRET']);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('Session expired');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.message || data.error || 'Request failed'));
  return data as T;
}

async function waitForWeb() {
  await sleep(1800);
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch('/login', { cache: 'no-store' });
      if (res.ok) {
        window.location.reload();
        return;
      }
    } catch {
      // The web service is restarting and not reachable yet.
    }
    await sleep(1000);
  }
  window.location.reload();
}

function ServiceCard({
  service,
  status,
  onAction,
  busyKey,
}: {
  service: 'web' | 'worker';
  status: ServiceStatus | undefined;
  onAction: (service: 'web' | 'worker', action: 'start' | 'stop' | 'restart') => void;
  busyKey: string | null;
}) {
  const label = service === 'web' ? 'Web app' : 'Worker';
  const running = Boolean(status?.running);
  const busy = (action: string) => busyKey === `${service}:${action}`;
  return (
    <div className="rounded-lg border border-black/10 p-4 dark:border-white/10">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{label}</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${running ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : status?.found ? 'bg-red-500/15 text-red-700 dark:text-red-300' : 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300'}`}
        >
          {status ? (status.found ? status.state : 'missing') : 'unknown'}
        </span>
      </div>
      <p className="mt-1 font-mono text-xs opacity-60">{status?.name ?? service}</p>
      {status?.startedAt && status.startedAt.startsWith('0') === false ? (
        <p className="mt-1 text-xs opacity-60">Started {new Date(status.startedAt).toLocaleString()}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {service === 'worker' && (
          <button
            type="button"
            disabled={Boolean(busyKey) || running}
            onClick={() => onAction('worker', 'start')}
            className="rounded border border-black/20 px-2.5 py-1.5 text-xs disabled:opacity-40 dark:border-white/20"
          >
            {busy('start') ? 'Starting…' : 'Start'}
          </button>
        )}
        <button
          type="button"
          disabled={Boolean(busyKey) || (service === 'worker' && !running)}
          onClick={() => onAction(service, 'restart')}
          className="rounded border border-black/20 px-2.5 py-1.5 text-xs disabled:opacity-40 dark:border-white/20"
        >
          {busy('restart') ? 'Restarting…' : 'Restart'}
        </button>
        {service === 'worker' && (
          <button
            type="button"
            disabled={Boolean(busyKey) || !running}
            onClick={() => onAction('worker', 'stop')}
            className="rounded border border-red-500/40 px-2.5 py-1.5 text-xs text-red-700 disabled:opacity-40 dark:text-red-300"
          >
            {busy('stop') ? 'Stopping…' : 'Stop'}
          </button>
        )}
      </div>
      {service === 'web' && (
        <p className="mt-2 text-xs opacity-60">Stopping the web app would make this page unreachable, so only restart is offered.</p>
      )}
    </div>
  );
}

export function OpsDashboard() {
  const [status, setStatus] = useState<OpsStatus | null>(null);
  const [env, setEnv] = useState<EnvResponse | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [envDirty, setEnvDirty] = useState(false);
  const [logs, setLogs] = useState('');
  const [logService, setLogService] = useState<'web' | 'worker'>('worker');
  const [logTail, setLogTail] = useState(200);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const data = await api<OpsStatus>('/api/ops/status');
      setStatus(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load status');
    }
  }, []);

  const loadEnv = useCallback(async () => {
    try {
      const data = await api<EnvResponse>('/api/ops/env');
      setEnv(data);
      const next: Record<string, string> = {};
      for (const key of data.editableKeys) {
        if (HIDDEN_ENV.has(key)) continue;
        const field = data.values[key];
        if (field && !field.secret) next[key] = field.value ?? '';
      }
      setValues(next);
      setEnvDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load environment');
    }
  }, []);

  const loadLogs = useCallback(async (service: 'web' | 'worker', tail: number) => {
    try {
      const data = await api<{ logs: string }>(`/api/ops/logs?service=${service}&tail=${tail}`);
      setLogs(data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load logs');
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    void loadEnv();
    void loadLogs('worker', 200);
  }, [loadStatus, loadEnv, loadLogs]);

  useEffect(() => {
    const timer = setInterval(() => {
      void loadStatus();
    }, 5000);
    return () => clearInterval(timer);
  }, [loadStatus]);

  function devMessage(text: string) {
    setMessage(text);
    setError(null);
  }

  async function handleAction(service: 'web' | 'worker', action: 'start' | 'stop' | 'restart') {
    if (action === 'stop' && !window.confirm('Stop the worker? Running jobs will pause until it is started again.')) return;
    setBusyKey(`${service}:${action}`);
    setError(null);
    setMessage(null);
    try {
      await api(`/api/ops/service/${service}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ delayMs: service === 'web' ? 500 : 0 }),
      });
      if (service === 'web') {
        devMessage('Web is restarting… waiting for it to come back.');
        await waitForWeb();
        return;
      }
      devMessage(`Worker ${action} requested.`);
      await loadStatus();
      await loadLogs('worker', logTail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyKey(null);
    }
  }

  async function saveEnv(restart: boolean) {
    if (!env) return;
    const changes: Record<string, string> = {};
    for (const key of env.editableKeys) {
      if (HIDDEN_ENV.has(key)) continue;
      const field = env.values[key];
      const current = values[key] ?? '';
      if (field?.secret) {
        if (current !== '') changes[key] = current;
      } else if (current !== (field?.value ?? '')) {
        changes[key] = current;
      }
    }
    if (Object.keys(changes).length === 0) {
      devMessage('No changes to save.');
      return;
    }
    setBusyKey('env');
    setError(null);
    setMessage(null);
    try {
      await api('/api/ops/env', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changes }),
      });
      await loadEnv();
      if (!restart) {
        devMessage('Saved .env. Restart the worker and/or web app to apply the changes.');
        return;
      }
      devMessage('Saved .env; restarting the worker and web app…');
      await api('/api/ops/service/worker/restart', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ delayMs: 0 }),
      }).catch(() => undefined);
      await api('/api/ops/service/web/restart', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ delayMs: 500 }),
      });
      await waitForWeb();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save environment');
    } finally {
      setBusyKey(null);
    }
  }

  async function changePassword() {
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusyKey('password');
    setError(null);
    setMessage(null);
    try {
      await api('/api/ops/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: newPassword }),
      });
      devMessage('Password saved. Web is restarting; log in again with the new password.');
      await sleep(1800);
      await new Promise<void>((resolve) => {
        let attempts = 0;
        const check = async () => {
          attempts++;
          try {
            const res = await fetch('/login', { cache: 'no-store' });
            if (res.ok || attempts > 60) {
              window.location.href = '/login';
              resolve();
              return;
            }
          } catch {
            // Still restarting.
          }
          setTimeout(check, 1000);
        };
        void check();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password');
    } finally {
      setBusyKey(null);
    }
  }

  const envKeys = env ? env.editableKeys.filter((key) => !HIDDEN_ENV.has(key)) : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Ops dashboard</h1>
        <p className="mt-1 text-sm opacity-70">Control the running app, edit configuration and read logs.</p>
      </div>

      {message && <p className="rounded border border-blue-500/40 bg-blue-500/10 p-2 text-sm">{message}</p>}
      {error && <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-700 dark:text-red-300">{error}</p>}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Services</h2>
          <button type="button" onClick={() => void loadStatus()} className="rounded border border-black/20 px-2 py-1 text-xs dark:border-white/20">
            Refresh
          </button>
        </div>
        {status ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <ServiceCard service="web" status={status.services.web} onAction={handleAction} busyKey={busyKey} />
            <ServiceCard service="worker" status={status.services.worker} onAction={handleAction} busyKey={busyKey} />
          </div>
        ) : (
          <p className="text-sm opacity-70">{error ? 'Ops agent not reachable.' : 'Loading…'}</p>
        )}
        {status?.disk && (
          <p className="mt-2 text-xs opacity-70">
            Data disk: {(status.disk.freeBytes / 1024 ** 3).toFixed(1)} GB free of {(status.disk.totalBytes / 1024 ** 3).toFixed(1)} GB ({status.disk.path})
          </p>
        )}
      </section>

      <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
        <h2 className="mb-2 text-sm font-semibold">Environment (.env)</h2>
        <p className="mb-3 text-xs opacity-70">
          Secret values are never shown. Leave a secret field blank to keep its current value. Changes take effect after restarting the services.
        </p>
        <div className="space-y-3">
          {envKeys.map((key) => {
            const field = env?.values[key];
            const secret = Boolean(field?.secret);
            return (
              <label key={key} className="block text-sm">
                <span className="mb-1 block">{LABELS[key] ?? key}</span>
                <input
                  type={secret ? 'password' : 'text'}
                  autoComplete="off"
                  value={values[key] ?? ''}
                  placeholder={secret ? (field?.configured ? `Configured (ends ${field.hint}) - leave blank to keep` : 'Not set') : ''}
                  onChange={(event) => {
                    const next = event.target.value;
                    setValues((prev) => ({ ...prev, [key]: next }));
                    setEnvDirty(true);
                  }}
                  className="w-full rounded border border-black/15 bg-transparent px-3 py-2 font-mono text-xs outline-none focus:border-black/40 dark:border-white/15"
                />
              </label>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(busyKey) || !envDirty}
            onClick={() => void saveEnv(false)}
            className="rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-40 dark:border-white/20"
          >
            Save .env
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey) || !envDirty}
            onClick={() => void saveEnv(true)}
            className="rounded bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-white dark:text-black"
          >
            Save &amp; restart services
          </button>
        </div>
        <p className="mt-3 text-xs opacity-60">
          Login password and session secret are managed below / with the CLI; they are not edited as plain text here.
        </p>
      </section>

      <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
        <h2 className="mb-2 text-sm font-semibold">Change login password</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block">New password</span>
            <input
              type="password"
              value={newPassword}
              autoComplete="new-password"
              onChange={(event) => setNewPassword(event.target.value)}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">Confirm password</span>
            <input
              type="password"
              value={confirmPassword}
              autoComplete="new-password"
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded border border-black/15 bg-transparent px-3 py-2 outline-none focus:border-black/40 dark:border-white/15"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={Boolean(busyKey)}
          onClick={() => void changePassword()}
          className="mt-3 rounded border border-black/20 px-3 py-2 text-sm disabled:opacity-40 dark:border-white/20"
        >
          {busyKey === 'password' ? 'Saving…' : 'Change password'}
        </button>
      </section>

      <section className="rounded-lg border border-black/10 p-4 dark:border-white/10">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">Logs</h2>
          <select
            value={logService}
            onChange={(event) => {
              const next = event.target.value as 'web' | 'worker';
              setLogService(next);
              void loadLogs(next, logTail);
            }}
            className="rounded border border-black/15 bg-transparent px-2 py-1 text-xs dark:border-white/15"
          >
            <option value="worker">Worker</option>
            <option value="web">Web</option>
          </select>
          <select
            value={logTail}
            onChange={(event) => {
              const next = Number(event.target.value);
              setLogTail(next);
              void loadLogs(logService, next);
            }}
            className="rounded border border-black/15 bg-transparent px-2 py-1 text-xs dark:border-white/15"
          >
            {[100, 200, 500, 1000].map((n) => (
              <option key={n} value={n}>
                {n} lines
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadLogs(logService, logTail)}
            className="ml-auto rounded border border-black/20 px-2 py-1 text-xs dark:border-white/20"
          >
            Refresh logs
          </button>
        </div>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-black/90 p-3 font-mono text-xs text-zinc-100">
          {logs || 'No log output.'}
        </pre>
      </section>
    </div>
  );
}
