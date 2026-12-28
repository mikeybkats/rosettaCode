import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'packages/vscode/media/**', 'packages/vscode/.vscode-test/**', 'packages/core/src/generated/**', 'examples/fixtures/**', '**/test-results/**', 'packages/viewer/e2e/.tmp/**', 'packages/viewer/test/.tmp/**', '**/.vitest/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // Tests reach into parsed JSON fixtures; `any` keeps them readable there.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  { files: ['**/*.mjs', 'scripts/**', 'eslint.config.js'], languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } } },
  {
    files: ['**/*.vrt.test.ts'],
    languageOptions: {
      globals: {
        document: 'readonly',
        window: 'readonly',
        HTMLElement: 'readonly',
        HTMLIFrameElement: 'readonly',
        Document: 'readonly',
        ShadowRoot: 'readonly',
        sessionStorage: 'readonly',
      },
    },
  },
);
