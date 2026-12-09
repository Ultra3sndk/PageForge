/**
 * Renderer bundler configuration.
 */

import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function contentSecurityPolicy(command: 'build' | 'serve'): Plugin {
  const connectExtras = command === 'serve' ? ' ws://localhost:* http://localhost:*' : '';
  return {
    name: 'pageforge-csp',
    transformIndexHtml(html) {
      return html.replaceAll('__PAGEFORGE_CSP_CONNECT__', connectExtras);
    },
  };
}

const packageAliases = [
  ['@pageforge/editor-ui/styles.css', '../../packages/editor-ui/src/styles.css'],
  ['@pageforge/spell/browser', '../../packages/spell/src/browser.ts'],
  ['@pageforge/model', '../../packages/model/src/index.ts'],
  ['@pageforge/docx-io', '../../packages/docx-io/src/index.ts'],
  ['@pageforge/formats', '../../packages/formats/src/index.ts'],
  ['@pageforge/editor-ui', '../../packages/editor-ui/src/index.ts'],
] as const;

export default defineConfig(({ command }) => ({
  root: fileURLToPath(new URL('./src/renderer', import.meta.url)),
  base: './',
  plugins: [react(), contentSecurityPolicy(command)],
  resolve: {
    alias: packageAliases.map(([name, relativePath]) => ({
      find: name,
      replacement: fileURLToPath(new URL(relativePath, import.meta.url)),
    })),
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/renderer', import.meta.url)),
    emptyOutDir: true,
    sourcemap: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: 'ooxml-vendor',
              test: /node_modules[\\/](@xmldom|fflate)[\\/]/,
            },
            {
              name: 'prosemirror-vendor',
              test: /node_modules[\\/]prosemirror-[^\\/]+[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    strictPort: false,
    fs: {
      allow: [fileURLToPath(new URL('../../..', import.meta.url))],
    },
  },
}));
