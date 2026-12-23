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
    restoreMocks: true,
    clearMocks: true,
    unstubEnvs: true,
  },
});
