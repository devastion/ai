import cloudflare from '@cloudflare/oxlint-config/vite-plus';
import { defineConfig } from 'vite-plus';

const ignoredPaths = [
  '.stage/**',
  '.temp/**',
  '**/dist/**',
  'tools/evals/fixtures/**',
];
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
    jsPlugins: [
      { name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' },
      './lint/paths.ts',
    ],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'typescript/no-non-null-assertion': 'off',
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    overrides: [
      {
        // Extensions get user directories only from Pi's exported resolvers
        // (getConfigDir and friends) and read extensions.json only through
        // @devastion/config. lint/paths.ts also covers process.env.* and path
        // strings, which no-restricted-properties cannot match.
        files: ['packages/**'],
        rules: {
          'paths/no-home-dir': 'error',
          'paths/no-extensions-json': 'error',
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
      {
        files: ['packages/config/**'],
        rules: { 'paths/no-extensions-json': 'off' },
      },
    ],
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts'],
  },
  run: {
    // Scripts are never cached: build:bin and verify:bin have side effects, and a cache hit would replay their output
    // instead of running them.
    cache: { scripts: false, tasks: true },
    // Tasks have no side effects, so they are cached on the files they read.
    tasks: {
      'check:generated':
        'node apps/agents/scripts/gen-plugins.ts --all --check',
      // Packages are imported only through their entry points (lint/boundaries.ts, packages/README.md).
      'lint:boundaries':
        'depcruise --config lint/boundaries.ts packages apps tools',
      // Unused files, exports and dependencies (knip.config.ts).
      'lint:unused': 'knip',
    },
  },
});
