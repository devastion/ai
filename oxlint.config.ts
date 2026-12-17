import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, '.vitepress/cache/**'],
  overrides: [
    {
      files: ['apps/pi/tests/{vim,ui}/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['**/extensions/**', '**/lib/**'],
                message:
                  'Tests reach the app through apps/pi/tests/harness, so that a refactor has one file to follow.',
              },
            ],
          },
        ],
      },
    },
  ],
  rules: {
    '@nkzw/no-instanceof': 'off',
    'import/no-namespace': 'off',
    'quality/no-reflect-apply': 'off',
    'quality/no-array-filter-map': 'off',
    'quality/no-unknown-returns': 'off',
    'quality/no-unsafe-dictionary-type': 'off',
    'unicorn/consistent-function-scoping': 'off',
    'unicorn/prefer-array-some': 'off',
  },
});
