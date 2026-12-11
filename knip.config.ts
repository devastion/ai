import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: [
        'scripts/*.ts',
        '.agents/skills/*/scripts/*.ts',
        'lint/*.ts',
        'skills/*/scripts/*.js',
      ],
      ignore: ['skills/*/evals/files/**'],
      ignoreDependencies: ['@earendil-works/pi-coding-agent'],
    },
    'apps/agents': {
      entry: ['agent.config.ts', 'scripts/*.ts'],
      ignoreDependencies: ['@devastion/plugins'],
    },
    'apps/docs': {
      entry: [
        'scripts/*.ts',
        'development/*.data.ts',
        '.vitepress/theme/trend-chart.ts',
      ],
    },
    'packages/*': {
      entry: ['tests/**/*.test.ts'],
      ignore: ['tests/fixtures/**'],
    },
    'integrations/hammerspoon': {
      entry: ['Pi.spoon2/*.ts', 'PiPilot.spoon2/*.ts', 'scripts/*.ts'],
      ignore: ['Pi.spoon2/*.js', 'PiPilot.spoon2/*.js'],
    },
    'tools/harness': {
      entry: ['test/**/*.e2e.ts', 'scripts/*.ts'],
    },
    'tools/evals': {
      entry: [
        'evals/**/*.eval.ts',
        'scripts/*.ts',
        'skill-creator/scripts/*.ts',
        'skill-creator/eval-viewer/*.ts',
        'tests/**/*.test.ts',
      ],
      ignore: ['fixtures/**'],
    },
  },
};

export default config;
