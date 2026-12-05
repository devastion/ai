import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['agent/**/*.test.ts', 'evals/tests/**/*.test.ts', 'scripts/**/*.test.ts'],
    // Skill script tests use node:test so the skills stay portable.
    exclude: [...configDefaults.exclude, 'agent/skills/**/scripts/**'],
  },
});
