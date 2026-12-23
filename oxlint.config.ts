import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, '.vitepress/cache/**'],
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
