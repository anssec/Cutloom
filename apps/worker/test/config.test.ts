import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('uses DATA_DIR when set', () => {
    expect(loadConfig({ DATA_DIR: '/mnt/nas/video-workflow' } as NodeJS.ProcessEnv).dataDir).toBe('/mnt/nas/video-workflow');
  });

  it('defaults local DATA_DIR to the repo data directory, not /data', () => {
    const config = loadConfig({} as NodeJS.ProcessEnv);
    expect(config.dataDir).toBe(path.resolve(process.cwd(), '../../data'));
    expect(config.dataDir).not.toBe('/data');
  });
});
