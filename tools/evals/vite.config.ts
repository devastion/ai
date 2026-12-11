import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    globalSetup: ['src/teardown.ts'],
    include: ['evals/**/*.eval.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
    fileParallelism: false,
    sequence: { concurrent: true },
    maxConcurrency: Number(process.env.EVAL_CONCURRENCY ?? '4') || 4,
  },
});
