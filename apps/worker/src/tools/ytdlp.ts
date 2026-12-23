import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { promises as dnsPromises } from 'node:dns';
import { isAllowedSourceUrl, isPublicIpAddress } from '@video-workflow/core/domain';
import { runCommand } from './exec';

export interface DownloadOptions {
  signal?: AbortSignal;
  ytdlpPath?: string;
  timeoutMs?: number;
  runCommandImpl?: typeof runCommand;
  lookupImpl?: typeof dnsPromises.lookup;
}

export async function assertPublicHostUrl(rawUrl: string, lookupImpl?: typeof dnsPromises.lookup): Promise<void> {
  if (!isAllowedSourceUrl(rawUrl)) {
    throw new Error('URL is not allowed: use a public http(s) URL');
  }
  const host = new URL(rawUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (isPublicIpAddress(host)) return;
  const lookup = lookupImpl ?? dnsPromises.lookup;
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = (await lookup(host, { all: true, verbatim: true })) as Array<{ address: string; family: number }>;
  } catch {
    throw new Error(`Could not resolve hostname ${host}`);
  }
  if (addresses.length === 0) throw new Error(`Could not resolve hostname ${host}`);
  for (const entry of addresses) {
    if (!isPublicIpAddress(entry.address)) {
      throw new Error(`Hostname ${host} resolves to a non-public address (${entry.address}); download refused`);
    }
  }
}

export function buildYtDlpArgs(url: string, destDir: string): string[] {
  return [
    '--no-playlist',
    '--no-progress',
    '-f',
    'bv*[height<=1080]+ba/b[height<=1080]/b',
    '--merge-output-format',
    'mp4',
    '-o',
    path.join(destDir, 'source.%(ext)s'),
    '--print',
    'after_move:filepath',
    url,
  ];
}

export async function downloadUrl(url: string, destDir: string, opts: DownloadOptions = {}): Promise<string> {
  await assertPublicHostUrl(url, opts.lookupImpl);
  mkdirSync(destDir, { recursive: true });
  const runner = opts.runCommandImpl ?? runCommand;
  const { stdout } = await runner(opts.ytdlpPath ?? process.env.YTDLP_PATH ?? 'yt-dlp', buildYtDlpArgs(url, destDir), {
    signal: opts.signal,
    timeoutMs: opts.timeoutMs ?? 30 * 60 * 1000,
  });
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const filePath = lines[lines.length - 1];
  if (!filePath || !existsSync(filePath)) {
    throw new Error('yt-dlp did not produce a downloadable file');
  }
  return filePath;
}
