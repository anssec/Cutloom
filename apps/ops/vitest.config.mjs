import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // macOS Finder creates AppleDouble "._*" resource-fork files that match the
    // default test glob; never pick them up.
    exclude: ['**/node_modules/**', '**/dist/**', '**/._*'],
  },
});
