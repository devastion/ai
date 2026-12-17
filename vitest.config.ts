import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/pi/tests/**/*.test.ts', 'packages/**/*.test.ts'],
    environment: 'node',

    env: { PI_GLYPHS: 'nerd' },
    restoreMocks: true,
    clearMocks: true,
    unstubEnvs: true,
  },
});
