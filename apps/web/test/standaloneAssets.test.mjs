import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { copyStandaloneAssets } from '../scripts/copy-standalone-assets.mjs';

const dirs = [];

afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function fixture(layout) {
  const appDir = mkdtempSync(join(tmpdir(), 'vw-standalone-'));
  dirs.push(appDir);
  mkdirSync(join(appDir, '.next', 'static', 'chunks'), { recursive: true });
  writeFileSync(join(appDir, '.next', 'static', 'chunks', 'app-abc.js'), 'console.log(1)');
  mkdirSync(join(appDir, '.next', 'standalone', layout), { recursive: true });
  writeFileSync(join(appDir, '.next', 'standalone', layout, 'server.js'), '// server');
  mkdirSync(join(appDir, 'public'), { recursive: true });
  writeFileSync(join(appDir, 'public', 'robots.txt'), 'User-agent: *');
  return { appDir, target: join(appDir, '.next', 'standalone', layout) };
}

describe('copyStandaloneAssets', () => {
  it('copies .next/static and public into a monorepo standalone app dir', async () => {
    const { appDir, target } = fixture(join('apps', 'web'));
    const result = await copyStandaloneAssets(appDir);
    expect(result.target).toBe(target);
    expect(existsSync(join(target, '.next', 'static', 'chunks', 'app-abc.js'))).toBe(true);
    expect(existsSync(join(target, 'public', 'robots.txt'))).toBe(true);
  });

  it('copies into a flat standalone layout', async () => {
    const appDir = mkdtempSync(join(tmpdir(), 'vw-standalone-flat-'));
    dirs.push(appDir);
    mkdirSync(join(appDir, '.next', 'static', 'chunks'), { recursive: true });
    writeFileSync(join(appDir, '.next', 'static', 'chunks', 'app-abc.js'), 'x');
    mkdirSync(join(appDir, '.next', 'standalone'), { recursive: true });
    writeFileSync(join(appDir, '.next', 'standalone', 'server.js'), '// server');
    const result = await copyStandaloneAssets(appDir);
    expect(result.target).toBe(join(appDir, '.next', 'standalone'));
    expect(existsSync(join(appDir, '.next', 'standalone', '.next', 'static', 'chunks', 'app-abc.js'))).toBe(true);
  });

  it('fails loudly when the build produced no static directory', async () => {
    const appDir = mkdtempSync(join(tmpdir(), 'vw-standalone-bad-'));
    dirs.push(appDir);
    mkdirSync(join(appDir, '.next', 'standalone', 'apps', 'web'), { recursive: true });
    writeFileSync(join(appDir, '.next', 'standalone', 'apps', 'web', 'server.js'), '// server');
    await expect(copyStandaloneAssets(appDir)).rejects.toThrow(/missing \.next\/static/);
  });
});
