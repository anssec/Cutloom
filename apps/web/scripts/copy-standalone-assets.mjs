#!/usr/bin/env node
/**
 * Next.js `output: 'standalone'` does not copy the static assets into the
 * standalone bundle. Without this step every /_next/static/* request 404s and
 * the browser shows "This page couldn't load".
 *
 * Runs automatically as the `postbuild` hook so a plain `pnpm build` (or any
 * rebuild after a code change) always produces a servable bundle.
 *
 * Copies (real files, not symlinks — a fresh build wipes .next anyway):
 *   .next/static -> <standalone app dir>/.next/static
 *   public/      -> <standalone app dir>/public
 */
import { cp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Locate the directory holding the standalone `server.js` entry. In a pnpm
 * monorepo it is `<standalone>/apps/web/server.js`; for a single-package app
 * it is `<standalone>/server.js`. Walk the tree instead of assuming a layout.
 */
async function findStandaloneAppDir(standaloneDir) {
  if (existsSync(path.join(standaloneDir, 'server.js'))) return standaloneDir;
  const skip = new Set(['node_modules', '.next', 'public', 'static']);
  const queue = [standaloneDir];
  const seen = new Set();
  while (queue.length > 0) {
    const dir = queue.shift();
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || skip.has(entry.name)) continue;
      const child = path.join(dir, entry.name);
      if (existsSync(path.join(child, 'server.js'))) return child;
      queue.push(child);
    }
  }
  return null;
}

async function sync(from, to, label) {
  if (!existsSync(from)) return false;
  await rm(to, { recursive: true, force: true });
  await cp(from, to, { recursive: true, dereference: true });
  console.log(`[copy-standalone-assets] ${label}: ${from} -> ${to}`);
  return true;
}

/**
 * Copy the static assets into the standalone bundle.
 * @param {string} appDir absolute path to the Next.js app (the dir holding .next/)
 * @returns {Promise<{copied: boolean, target: string | null}>}
 */
export async function copyStandaloneAssets(appDir) {
  const nextDir = path.join(appDir, '.next');
  const standaloneDir = path.join(nextDir, 'standalone');
  if (!existsSync(standaloneDir)) {
    console.log('[copy-standalone-assets] no .next/standalone (output is not standalone) — skipping');
    return { copied: false, target: null };
  }

  const staticDir = path.join(nextDir, 'static');
  if (!existsSync(staticDir)) {
    throw new Error('[copy-standalone-assets] missing .next/static — did the build fail?');
  }

  const target = await findStandaloneAppDir(standaloneDir);
  if (!target) {
    throw new Error(`[copy-standalone-assets] no server.js found under ${standaloneDir}`);
  }

  await sync(staticDir, path.join(target, '.next', 'static'), 'static');
  await sync(path.join(appDir, 'public'), path.join(target, 'public'), 'public');

  // Sanity check: the served HTML references /_next/static/chunks/*.js
  if (!existsSync(path.join(target, '.next', 'static', 'chunks'))) {
    throw new Error('[copy-standalone-assets] static copy produced no chunks directory');
  }
  console.log('[copy-standalone-assets] ok');
  return { copied: true, target };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    await copyStandaloneAssets(appDir);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
