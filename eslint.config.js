import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.cache/**',
      '**/fixtures/**',
      'apps/desktop/dist/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
    },
  },
  // Node environments (main process, preload, scripts, tools, spell Node entry, tests)
  {
    files: [
      'apps/desktop/src/main/**/*.{ts,cts}',
      'apps/desktop/src/preload/**/*.{ts,cts}',
      'apps/desktop/src/shared/**/*.{ts,cts}',
      'apps/desktop/scripts/**/*.{js,mjs}',
      'apps/desktop/*.{js,mjs,ts}',
      'packages/spell/src/{index,node,dictionaries,checker}.ts',
      'scripts/**/*.{js,mjs}',
      'tools/**/*.{ts,js,mjs}',
      '**/test/**/*.{ts,tsx}',
      'vitest.config.ts',
      'eslint.config.js',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  // Browser / renderer environments — enforce boundary: never import Node or @pageforge/spell Node entry
  {
    files: [
      'apps/desktop/src/renderer/**/*.{ts,tsx}',
      'packages/editor-ui/src/**/*.{ts,tsx}',
      'packages/spell/src/{browser,grammar,thesaurus,checker-types}.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@pageforge/spell',
              message: 'Use @pageforge/spell/browser + IPC spellCheck in renderer / editor-ui.',
            },
            {
              name: '@pageforge/spell/node',
              message: 'Never import @pageforge/spell/node in renderer / editor-ui.',
            },
            {
              name: 'electron',
              message: 'Renderer / editor-ui must communicate via preload window.pageforge.',
            },
          ],
          patterns: [
            {
              group: ['node:*'],
              message: 'Node built-ins are forbidden in browser/renderer code.',
            },
          ],
        },
      ],
    },
  },
  // Pure portable packages (no Node built-ins, no Electron)
  {
    files: [
      'packages/model/src/**/*.ts',
      'packages/docx-io/src/**/*.ts',
      'packages/formats/src/**/*.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.es2022,
        TextDecoder: 'readonly',
        TextEncoder: 'readonly',
        atob: 'readonly',
        btoa: 'readonly',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'electron',
              message: 'Core packages must not depend on Electron.',
            },
          ],
          patterns: [
            {
              group: ['node:*'],
              message: 'Core packages must stay portable (no node:* imports in src/).',
            },
          ],
        },
      ],
    },
  },
);
