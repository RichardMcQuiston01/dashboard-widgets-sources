// @ts-check
// ESLint flat config for the package source, tests and build config.
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/', 'node_modules/', 'coverage/', '.changeset/'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      // Allow intentionally unused parameters and destructured values when prefixed with _.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    // The library runs in Node, Bun, Deno and browsers unchanged: no Node
    // built-ins, no Bun, and I/O only through the transports the caller
    // injects or the standard globals looked up at start time.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'node:*',
                'fs',
                'path',
                'os',
                'child_process',
                'bun',
                'bun:*',
              ],
              message: 'src/ must run in Node, Bun and browsers unchanged.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Bun', message: 'No Bun.* globals in src/.' },
        {
          name: 'process',
          message: 'No process in src/; take options instead.',
        },
        { name: 'Buffer', message: 'Use Uint8Array in src/.' },
        { name: 'require', message: 'Use ES imports in src/.' },
      ],
    },
  }
);
