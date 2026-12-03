import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

/**
 * Workspace packages are consumed as TypeScript source by the test runner and by
 * Vite, so no build step is required before running tests.
 */
const packageAliases = [
  ['@pageforge/model', 'packages/model/src/index.ts'],
  ['@pageforge/docx-io', 'packages/docx-io/src/index.ts'],
  ['@pageforge/formats', 'packages/formats/src/index.ts'],
  ['@pageforge/editor-ui', 'packages/editor-ui/src/index.ts'],
  ['@pageforge/spell/browser', 'packages/spell/src/browser.ts'],
  ['@pageforge/spell/node', 'packages/spell/src/node.ts'],
  ['@pageforge/spell', 'packages/spell/src/index.ts'],
] as const;
export default defineConfig({
  resolve: {
    alias: packageAliases.map(([name, relativePath]) => ({
      find: name,
      replacement: fileURLToPath(new URL(relativePath, import.meta.url)),
    })),
  },
  test: {
    include: [
      'packages/*/test/**/*.test.{ts,tsx}',
      'apps/*/test/**/*.test.{ts,tsx}',
      'tools/**/test/**/*.test.ts',
    ],
    environment: 'node',
    testTimeout: 30_000,
  },
});
