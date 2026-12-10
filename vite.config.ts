import cloudflare from '@cloudflare/oxlint-config/vite-plus';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  staged: {
    '*': 'vp check --fix',
  },
  fmt: {
    printWidth: 80,
    singleQuote: true,
    jsxSingleQuote: true,
    sortPackageJson: {
      sortScripts: true,
    },
  },
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    options: { typeCheck: true },
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'typescript/no-non-null-assertion': 'off',
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
  },
  run: {
    cache: true,
  },
});
