import { defineConfig } from 'knip/config';

export default defineConfig({
  workspaces: {
    '.': { project: ['scripts/**/*.ts', 'domains/**/*.ts'] },
    'apps/evals': { project: ['**/*.ts'] },
    'apps/docs': { project: ['.vitepress/**/*.mts'] },
    'packages/shared': { project: ['**/*.ts'] },
    'packages/resources': { project: ['**/*.ts'] },
    'packages/evals': {
      // The tests spawn the fake agent as a separate process.
      entry: ['fixtures/headless/fake-agent.ts'],
      project: ['**/*.ts'],
    },
  },
});
