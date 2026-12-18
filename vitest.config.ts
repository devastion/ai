import { defineConfig } from 'vitest/config';

export default defineConfig({
  envDir: false,
  test: {
    include: [
      'apps/**/*.test.ts',
      'domains/**/*.test.ts',
      'packages/**/*.test.ts',
    ],
    environment: 'node',

    env: { PI_GLYPHS: 'nerd' },
    restoreMocks: true,
    clearMocks: true,
    unstubEnvs: true,
  },
});
