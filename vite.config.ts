import cloudflare from '@cloudflare/oxlint-config/vite-plus';
import { defineConfig } from 'vite-plus';

const ignoredPaths = ['vendor/**', '.stage/**', '**/dist/**'];
const homeDirMessage =
  'Use the directory resolvers from @earendil-works/pi-coding-agent (getConfigDir, getDataDir, getStateDir, getCacheDir).';

export default defineConfig({
  staged: {
    '*': 'vp check --fix',
  },
  fmt: {
    ignorePatterns: ignoredPaths,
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
    ignorePatterns: [...cloudflare.ignorePatterns, ...ignoredPaths],
    options: { typeCheck: true },
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'typescript/no-non-null-assertion': 'off',
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    overrides: [
      {
        // Extensions get user directories only from Pi's exported resolvers
        // (getConfigDir and friends). `lint:paths` also covers process.env.*,
        // which no-restricted-properties cannot match.
        files: ['packages/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [
                { name: 'node:os', message: homeDirMessage },
                { name: 'os', message: homeDirMessage },
              ],
            },
          ],
          'no-restricted-properties': [
            'error',
            { object: 'os', property: 'homedir', message: homeDirMessage },
          ],
        },
      },
    ],
  },
  run: {
    // Scripts are never cached: build:bin and verify:bin have side effects, and a cache hit would replay their output
    // instead of running them.
    cache: { scripts: false, tasks: true },
  },
});
