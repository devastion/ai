import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    include: ['test/**/*.e2e.ts'],
    testTimeout: 120_000,
    fileParallelism: false,
  },
});
