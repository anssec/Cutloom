import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function loadMountedEnvFile(): void {
  const file = process.env.ENV_FILE ?? path.resolve(process.cwd(), '../../.env');
  if (!existsSync(file)) return;
  try {
    const text = readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
      if (!match) continue;
      let value = match[2];
      if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  } catch {
    // Keep the existing environment if the file cannot be read.
  }
}
