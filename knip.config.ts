import { defineConfig } from 'knip/config';

export default defineConfig({
  workspaces: {
    '.': {
      project: [
        'scripts/**/*.ts',
        'domains/**/*.ts',
        'apps/pi/scripts/**/*.ts',
      ],
    },
    'apps/pi': {
      entry: ['config/**/*.ts', 'extensions/**/*.ts'],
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
