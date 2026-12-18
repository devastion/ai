import { defineConfig } from 'knip/config';

export default defineConfig({
  workspaces: {
    '.': {
      entry: ['scripts/{build,link}.ts', 'domains/*/extensions/**/*.ts'],
      project: ['scripts/**/*.ts', 'domains/**/*.ts'],
      // The screenshot renderer loads the font directly from its file path.
      ignoreDependencies: ['@fontsource/maple-mono'],
      ignoreBinaries: ['ast-grep'],
    },
    'apps/pi': {
      entry: ['config/**/*.ts', 'extensions/**/*.ts'],
      ignoreBinaries: ['nvim'],
      project: ['**/*.ts'],
    },
    'apps/evals': { project: ['**/*.ts'] },
    'apps/docs': { project: ['.vitepress/**/*.mts'] },
    'packages/shared': { project: ['**/*.ts'] },
    'packages/resources': { project: ['**/*.ts'] },
    'packages/evals': { project: ['**/*.ts'] },
    'packages/telemetry': { project: ['**/*.ts'] },
  },
});
