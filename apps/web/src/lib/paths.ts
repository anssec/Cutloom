import path from 'node:path';

export function dataDir(): string {
  return process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(process.cwd(), '../../data');
}

function insideDataDir(root: string, abs: string): string | null {
  if (abs === root || abs.startsWith(`${root}${path.sep}`)) return abs;
  return null;
}

/**
 * Resolve a stored asset path to a file inside the configured data directory.
 *
 * Rows created by the old containerised deployment store absolute paths rooted
 * at the container mount (e.g. `/data/jobs/<id>/render/video.mp4`), while the
 * host data directory is something else (`/mnt/nas/video-workflow`). Such
 * legacy paths are re-rooted under the current DATA_DIR; anything that still
 * escapes the data directory resolves to null.
 */
export function resolveStoredPath(stored: string): string | null {
  const root = path.resolve(dataDir());
  const direct = insideDataDir(root, path.resolve(stored));
  if (direct) return direct;
  const legacyRoot = '/data';
  if (stored === legacyRoot || stored.startsWith(`${legacyRoot}${path.sep}`)) {
    const relative = path.relative(legacyRoot, stored);
    return insideDataDir(root, path.resolve(root, relative));
  }
  return null;
}

export function uploadsDir(): string {
  return path.join(dataDir(), 'uploads');
}

export function maxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB ?? 2048);
  return (Number.isFinite(mb) && mb > 0 ? mb : 2048) * 1024 * 1024;
}
