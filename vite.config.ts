import cloudflare from '@cloudflare/oxlint-config/vite-plus';
import { defineConfig } from 'vite-plus';

const ignoredPaths = [
  '.stage/**',
  '.temp/**',
  '.worktrees/**',
  '**/dist/**',
  'tools/evals/fixtures/**',
  // Generated: the compiled Spoon and the vendored Hammerspoon 2 types.
  'integrations/hammerspoon/Pi.spoon2/init.{js,d.ts}',
  'integrations/hammerspoon/types/**',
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
      './lint/ui.ts',
    ],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'typescript/no-non-null-assertion': 'off',
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    overrides: [
      {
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
      {
        // Extensions ask the user through the UI kit (lint/ui.ts); the kit wraps Pi's dialogs itself.
        files: ['packages/**'],
        rules: { 'ui/no-direct-dialogs': 'error' },
      },
      {
        // The Spoon logs to the Hammerspoon 2 console.
        files: ['integrations/hammerspoon/**'],
        rules: { 'no-console': 'off' },
      },
      {
        files: ['packages/ui/**'],
        rules: { 'ui/no-direct-dialogs': 'off' },
      },
    ],
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts'],
  },
  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      'check:generated':
        'node apps/agents/scripts/gen-plugins.ts --all --check && node integrations/hammerspoon/scripts/build.ts --check',
      // Bundled skills and prompt templates: frontmatter Pi can load, links that resolve.
      'check:resources':
        'bash skills/write-skill/scripts/validate.sh skills prompts',
      'lint:boundaries':
        'depcruise --config lint/boundaries.ts packages apps tools',
      'lint:unused': 'knip',
    },
  },
});
