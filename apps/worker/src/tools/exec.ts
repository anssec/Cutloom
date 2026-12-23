import { spawn } from 'node:child_process';

export class CommandError extends Error {
  code: number | null;
  stderr: string;

  constructor(message: string, code: number | null, stderr: string) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
    this.stderr = stderr;
  }
}

export interface RunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  cwd?: string;
  maxBuffer?: number;
  killGraceMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

const DEFAULT_MAX_BUFFER = 10 * 1024 * 1024;
const KILL_GRACE_MS = 5000;

export function runCommand(command: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const maxBuffer = opts.maxBuffer ?? DEFAULT_MAX_BUFFER;
    if (opts.signal?.aborted) {
      reject(new CommandError(`${command} aborted`, null, ''));
      return;
    }

    let settled = false;
    let exited = false;
    let sigtermSent = false;
    let killTimer: NodeJS.Timeout | undefined;
    const killGraceMs = opts.killGraceMs ?? KILL_GRACE_MS;
    let timeoutTimer: NodeJS.Timeout | undefined;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;

    const child = spawn(command, args, {
      cwd: opts.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      ...(opts.env ? { env: opts.env } : {}),
    });

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };

    const kill = () => {
      if (exited) return;
      if (!sigtermSent) {
        sigtermSent = true;
        child.kill('SIGTERM');
      }
      if (!killTimer) {
        killTimer = setTimeout(() => {
          if (!exited) child.kill('SIGKILL');
        }, killGraceMs);
        killTimer.unref?.();
      }
    };

    const onAbort = () => kill();
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    if (opts.timeoutMs !== undefined) {
      timeoutTimer = setTimeout(() => {
        kill();
        finish(() => reject(new CommandError(`${command} timed out after ${opts.timeoutMs}ms`, null, '')));
      }, opts.timeoutMs);
    }

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxBuffer) {
        kill();
        finish(() => reject(new CommandError(`${command} output exceeded maxBuffer`, null, '')));
        return;
      }
      stdoutChunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes > maxBuffer) {
        kill();
        finish(() => reject(new CommandError(`${command} stderr exceeded maxBuffer`, null, '')));
        return;
      }
      stderrChunks.push(chunk);
    });

    child.on('error', (error) => {
      exited = true;
      if (killTimer) clearTimeout(killTimer);
      finish(() => reject(new CommandError(`${command} failed to start: ${error.message}`, null, '')));
    });

    child.on('close', (code, signal) => {
      exited = true;
      if (killTimer) clearTimeout(killTimer);
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      if (opts.signal?.aborted) {
        finish(() => reject(new CommandError(`${command} aborted`, code, stderr)));
        return;
      }
      if (code !== 0) {
        const reason = signal ? `signal ${signal}` : `exit code ${code}`;
        finish(() => reject(new CommandError(`${command} failed (${reason}): ${stderr.trim().slice(-500)}`, code, stderr)));
        return;
      }
      finish(() => resolve({ stdout, stderr }));
    });
  });
}
