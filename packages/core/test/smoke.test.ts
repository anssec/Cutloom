import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

it('web dev script uses port 3100, not 3000', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../apps/web/package.json', import.meta.url), 'utf8'));
  expect(pkg.scripts.dev).toContain('3100');
  expect(pkg.scripts.start).toContain('3100');
});
