import { join } from 'node:path';
import { ROOT } from '@devastion/harness';
import { describe, expect, it } from 'vite-plus/test';
import { runEval, runNumbers } from '../src/run.ts';
import { initRepo } from '../src/setup.ts';
import {
  EVALS_DIRNAME,
  FILES_DIRNAME,
  loadPromptEvals,
  resolveFixture,
  toCheck,
} from '../src/skill-cases.ts';

const DEFAULT_FIXTURE = 'project';

const selected = new Set(
  (process.env.EVAL_PROMPT ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean),
);
const templates = loadPromptEvals(join(ROOT, 'prompts')).filter(
  ({ template }) => selected.size === 0 || selected.has(template),
);

describe.each(templates)('prompt template $template', (item) => {
  describe.each(item.cases)('case $id', (promptCase) => {
    it.each(runNumbers())('run %i', async (run) => {
      const fixtureDir = resolveFixture(
        item.dir,
        promptCase.fixture ?? DEFAULT_FIXTURE,
      );
      const result = await runEval(
        {
          name: `prompt-${item.template}-${promptCase.id}`,
          ...(fixtureDir && { fixtureDir }),
          files: promptCase.files.map((file) => ({
            from: join(item.dir, EVALS_DIRNAME, FILES_DIRNAME, file),
            to: file,
          })),
          prompt: promptCase.prompt,
          setup: [...(promptCase.git ? initRepo() : []), ...promptCase.setup],
          checks: promptCase.checks.map((spec) => toCheck(spec)),
          assertions: promptCase.assertions,
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
      expect(result.assertions.filter((a) => !a.passed)).toEqual([]);
      expect(result.exitCode, result.stderr).toBe(0);
    });
  });
});
