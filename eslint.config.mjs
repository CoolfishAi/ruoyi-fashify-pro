import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';

export default [
  {
    ignores: [
      '.worktrees/**',
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'frontend/src/api/generated/**',
      'frontend-react/src/api/generated/**',
      'backend/uploads/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/essential'],
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['backend/src/**/*.ts', 'backend/tests/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['frontend/src/**/*.{ts,vue}', 'frontend/tests/**/*.ts'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
        sourceType: 'module',
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'vue/multi-word-component-names': 'off',
    },
  },
  {
    files: ['frontend/src/**/*.{ts,vue}'],
    ignores: ['frontend/src/utils/request.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'axios',
              message: "Use generated clients from '@/api' (or uploadMultipart/downloadBlob from '@/utils/request') instead of raw axios.",
            },
            {
              name: '@/utils/request',
              importNames: ['default', 'http', 'apiRequest'],
              message: "Use Orval generated API clients from '@/api' with unwrapApi() instead of hand-written http/apiRequest calls.",
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/\\/admin-api\\/\\.\\./]',
          message: 'Do not traverse out of /admin-api; call /health or /admin-api/... directly.',
        },
        {
          selector: 'Literal[value=/\\/sse\\?token=/]',
          message: 'Use POST /system/notify/sse-ticket and connect with ?ticket=, never ?token=.',
        },
        {
          selector: 'TemplateElement[value.raw=/\\/sse\\?token=/]',
          message: 'Use POST /system/notify/sse-ticket and connect with ?ticket=, never ?token=.',
        },
      ],
    },
  },
  {
    files: ['frontend-react/src/**/*.{ts,tsx}', 'frontend-react/tests/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/refs': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['frontend-react/src/**/*.{ts,tsx}'],
    ignores: ['frontend-react/src/utils/request.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'axios',
              message: "Use generated clients from '@/api' (or uploadMultipart/downloadBlob from '@/utils/request') instead of raw axios.",
            },
            {
              name: '@/utils/request',
              importNames: ['default', 'http', 'apiRequest'],
              message: "Use Orval generated API clients from '@/api' with unwrapApi() instead of hand-written http/apiRequest calls.",
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/\\/admin-api\\/\\.\\./]',
          message: 'Do not traverse out of /admin-api; call /health or /admin-api/... directly.',
        },
        {
          selector: 'Literal[value=/\\/sse\\?token=/]',
          message: 'Use POST /system/notify/sse-ticket and connect with ?ticket=, never ?token=.',
        },
        {
          selector: 'TemplateElement[value.raw=/\\/sse\\?token=/]',
          message: 'Use POST /system/notify/sse-ticket and connect with ?ticket=, never ?token=.',
        },
      ],
    },
  },
];
