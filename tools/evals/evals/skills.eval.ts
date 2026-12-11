import { join } from 'node:path';
import { ROOT } from '@devastion/harness';
import { describe, expect, it } from 'vite-plus/test';
import { skillRead } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';
import type { EvalCase, Variant } from '../src/run.ts';
import { append, initRepo } from '../src/setup.ts';
import {
  EVALS_DIRNAME,
  FILES_DIRNAME,
  hashEvals,
  hashSkill,
  loadSkillEvals,
  resolveFixture,
  toCheck,
} from '../src/skill-cases.ts';
import type { SkillCase, SkillEvals } from '../src/skill-cases.ts';

const VARIANTS: ReadonlyArray<Variant> = ['with_skill', 'without_skill'];
const TRIGGER_THRESHOLD = 0.5;
const TRIGGER_FIXTURE = 'project';
const TRIGGER_SETUP = [
  ...initRepo(),
  'git checkout -q -b feature',
  append('src/cart.js', 'export const isEmpty = () => items.length === 0;'),
  'git commit -qam "Add isEmpty"',
  append('src/cart.js', 'export const clear = () => { items.length = 0; };'),
  'git add src/cart.js',
];

const selected = new Set(
  (process.env.EVAL_SKILL ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean),
);
const skills = loadSkillEvals(join(ROOT, 'skills')).filter(
  ({ skill }) => selected.size === 0 || selected.has(skill),
);

function caseOf(
  item: SkillEvals,
  skillCase: SkillCase,
  variant: Variant,
): EvalCase {
  const fixtureDir = skillCase.fixture
    ? resolveFixture(item.dir, skillCase.fixture)
    : undefined;
  return {
    name: `${item.skill}-${skillCase.id}`,
    skill: item.skill,
    variant,
    skillHash: hashSkill(item.dir),
    evalsHash: hashEvals(item.dir),
    ...(fixtureDir && { fixtureDir }),
    files: skillCase.files.map((file) => ({
      from: join(item.dir, EVALS_DIRNAME, FILES_DIRNAME, file),
      to: file,
    })),
    prompt: skillCase.prompt,
    setup: [...(skillCase.git ? initRepo() : []), ...skillCase.setup],
    checks: skillCase.checks
      .filter(
        (spec) =>
          variant === 'with_skill' ||
          spec.type !== 'skillRead' ||
          spec.skill !== item.skill,
      )
      .map((spec) => toCheck(spec)),
    assertions: skillCase.assertions,
  };
}

describe.each(skills.filter(({ cases }) => cases.length > 0))(
  'skill $skill',
  (item) => {
    describe.each(item.cases)('case $id', (skillCase) => {
      describe.each(VARIANTS)('%s', (variant) => {
        it.each(runNumbers())('run %i', async (run) => {
          const result = await runEval(caseOf(item, skillCase, variant), run);
          if (variant === 'without_skill') {
            expect(result.guard, 'the baseline must not see the skill').toEqual(
              expect.objectContaining({ pass: true }),
            );
            return;
          }
          expect(result.checks.filter((c) => !c.pass)).toEqual([]);
          expect(result.assertions.filter((a) => !a.passed)).toEqual([]);
          expect(result.exitCode, result.stderr).toBe(0);
        });
      });
    });
  },
);

describe.each(skills.filter(({ triggers }) => triggers.length > 0))(
  'skill $skill triggers',
  (item) => {
    describe.each(item.triggers.map((query, index) => ({ query, index })))(
      'query $index ($query.split)',
      ({ query, index }) => {
        it('is routed as expected', async () => {
          const triggered: Array<boolean> = [];
          for (const run of runNumbers()) {
            const result = await runEval(
              {
                name: `${item.skill}-trigger-${index + 1}`,
                skill: item.skill,
                skillHash: hashSkill(item.dir),
                evalsHash: hashEvals(item.dir),
                fixture: TRIGGER_FIXTURE,
                prompt: query.query,
                setup: TRIGGER_SETUP,
                checks: [skillRead(item.skill)],
                trigger: {
                  shouldTrigger: query.shouldTrigger,
                  split: query.split,
                },
              },
              run,
            );
            triggered.push(result.trigger?.triggered === true);
          }
          const rate = triggered.filter(Boolean).length / triggered.length;
          expect(rate >= TRIGGER_THRESHOLD).toBe(query.shouldTrigger);
        });
      },
    );
  },
);
