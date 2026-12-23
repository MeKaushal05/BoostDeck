import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default tseslint.config(
  {
    ignores: ['out/**', 'dist/**', 'release/**', 'build/**', 'coverage/**', 'node_modules/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/main/ops/exec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'node:child_process',
              message: 'Use src/main/ops/exec.ts instead of importing child_process directly.',
            },
            {
              name: 'child_process',
              message: 'Use src/main/ops/exec.ts instead of importing child_process directly.',
            },
            {
              name: 'node:fs',
              message:
                'Use src/main/ops/privacyGuard.ts (or journal.ts for the journal) instead of raw fs.',
            },
            {
              name: 'fs',
              message:
                'Use src/main/ops/privacyGuard.ts (or journal.ts for the journal) instead of raw fs.',
            },
            {
              name: 'node:fs/promises',
              message:
                'Use src/main/ops/privacyGuard.ts (or journal.ts for the journal) instead of raw fs/promises.',
            },
            {
              name: 'fs/promises',
              message:
                'Use src/main/ops/privacyGuard.ts (or journal.ts for the journal) instead of raw fs/promises.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/main/ops/privacyGuard.ts', 'src/main/ops/journal.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'node:child_process',
              message: 'Use src/main/ops/exec.ts instead of importing child_process directly.',
            },
            {
              name: 'child_process',
              message: 'Use src/main/ops/exec.ts instead of importing child_process directly.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/main/ops/exec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'node:fs',
              message: 'Use src/main/ops/privacyGuard.ts instead of raw fs.',
            },
            {
              name: 'fs',
              message: 'Use src/main/ops/privacyGuard.ts instead of raw fs.',
            },
            {
              name: 'node:fs/promises',
              message: 'Use src/main/ops/privacyGuard.ts instead of raw fs/promises.',
            },
            {
              name: 'fs/promises',
              message: 'Use src/main/ops/privacyGuard.ts instead of raw fs/promises.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
);
