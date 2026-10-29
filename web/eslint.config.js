import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default [
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node }
    }
  },
  {
    languageOptions: {
      globals: { ...globals.browser }
    }
  },
  {
    // 01-architecture 硬性规则：core 不 import React/UI/app，保证可在 Node 无头运行
    files: ['src/core/**/*.ts', 'src/core/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'core 不得依赖 React（01-architecture §3）' },
            { name: 'react-dom', message: 'core 不得依赖 React DOM（01-architecture §3）' }
          ],
          patterns: [
            {
              group: ['*/ui/*', 'ui/*', '*/app/*', 'app/*'],
              message: 'core 不得依赖 UI/app 层（01-architecture §3）'
            }
          ]
        }
      ]
    }
  }
];
