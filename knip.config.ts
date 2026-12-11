// Knip: unused files, exports and dependencies (`vp run lint:unused`). Entry points knip cannot infer are listed per
// workspace: CLI scripts run by path, and test files (Vite+ runs them, so knip's Vitest plugin does not see them).
import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['scripts/*.ts', '.agents/skills/*/scripts/*.ts', 'lint/*.ts'],
      // The catalog pin that satisfies the extensions' Pi peer in development and carries the fork patch.
      ignoreDependencies: ['@earendil-works/pi-coding-agent'],
    },
    'apps/agents': {
      entry: ['agent.config.ts', 'scripts/*.ts'],
      // Deployed by scripts/build-bin.ts (`pnpm deploy --filter @devastion/plugins`), never imported.
      ignoreDependencies: ['@devastion/plugins'],
    },
    'apps/docs': {
      entry: ['scripts/*.ts'],
    },
    'packages/*': {
      entry: ['tests/**/*.test.ts'],
      // Files the tests read as input, not modules.
      ignore: ['tests/fixtures/**'],
    },
    'tools/harness': {
      entry: ['test/**/*.e2e.ts'],
    },
    'tools/evals': {
      entry: ['evals/**/*.eval.ts'],
      // Task projects the evals copy for the model to work on.
      ignore: ['fixtures/**'],
    },
  },
};

export default config;
