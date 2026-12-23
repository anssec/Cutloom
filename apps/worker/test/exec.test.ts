import { describe, expect, it } from 'vitest';
import { CommandError, runCommand } from '../src/tools/exec';

describe('runCommand', () => {
  it('captures stdout from a successful child', async () => {
    const result = await runCommand(process.execPath, ['-e', "console.log('ok')"]);
    expect(result.stdout).toContain('ok');
    expect(result.stderr).toBe('');
  });

  it('rejects a non-zero child with CommandError carrying code and stderr', async () => {
    await expect(
      runCommand(process.execPath, ['-e', "console.error('bad'); process.exit(3)"]),
    ).rejects.toMatchObject({ name: 'CommandError', code: 3 });
    const error = await runCommand(process.execPath, ['-e', "console.error('bad'); process.exit(3)"]).catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(CommandError);
    expect((error as CommandError).stderr).toContain('bad');
  });

  it('kills a long child when the signal aborts', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const promise = runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    await expect(promise).rejects.toBeInstanceOf(CommandError);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('escalates to SIGKILL when a child ignores SIGTERM', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const promise = runCommand(
      process.execPath,
      ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"],
      { signal: controller.signal, killGraceMs: 150 },
    );
    setTimeout(() => controller.abort(), 100);
    await expect(promise).rejects.toBeInstanceOf(CommandError);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('kills a child that exceeds its timeout', async () => {
    const started = Date.now();
    await expect(
      runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 100 }),
    ).rejects.toBeInstanceOf(CommandError);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
