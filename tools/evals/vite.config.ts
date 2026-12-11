// Behavioural evals of the built agents against a real model (`vp run @devastion/evals#eval`); never part of
// `vp test`, `vp run check` or `vp run verify`. Cases run one at a time.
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
