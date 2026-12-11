import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    include: ['evals/**/*.eval.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
    fileParallelism: false,
    sequence: { concurrent: false },
  },
});
