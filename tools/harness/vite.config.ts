// The harness's end-to-end suites: they run the built agents (`vp run build` first), so they are not part of `vp test`.
import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    include: ['test/**/*.e2e.ts'],
    testTimeout: 120_000,
    // Each case spawns a binary; run files one at a time to keep machines responsive.
    fileParallelism: false,
  },
});
