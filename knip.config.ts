import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: [
        'scripts/*.ts',
        '.agents/skills/*/scripts/*.ts',
        'lint/*.ts',
        '.pi/extensions/*/index.ts',
        '.pi/extensions/*/tests/**/*.test.ts',
      ],
    },
    'apps/agents': {
      entry: ['agent.config.ts', 'scripts/*.ts'],
      ignoreDependencies: ['@devastion/plugins'],
    },
    'apps/docs': {
      entry: ['scripts/*.ts'],
    },
    'packages/*': {
      entry: ['tests/**/*.test.ts'],
      ignore: ['tests/fixtures/**'],
    },
    'integrations/hammerspoon': {
      entry: ['Pi.spoon2/init.{ts,js}', 'scripts/*.ts'],
    },
    'tools/harness': {
      entry: ['test/**/*.e2e.ts', 'scripts/*.ts'],
    },
    'tools/evals': {
      entry: ['evals/**/*.eval.ts'],
      ignore: ['fixtures/**'],
    },
  },
};

export default config;
