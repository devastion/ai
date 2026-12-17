import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { defaults, envModel } from './config.ts';
import { qualityCases, repositorySkills, triggerCases } from './fixtures.ts';

export type LiveCommand = 'run' | 'triggers' | 'improve';
function integer(
  value: string,
  name: string,
  min: number,
  max: number,
): number {
  const number = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(number) ||
    number < min ||
    number > max
  ) {
    throw new Error(`--${name} must be an integer from ${min} to ${max}`);
  }
  return number;
}

export function liveOptions(
  command: LiveCommand,
  {
    skill: target,
    all,
    model = envModel(),
    repetitions = defaults.repetitions,
    iterations = defaults.iterations,
    seed = defaults.seed,
    component,
  }: {
    skill?: string;
    all?: boolean;
    model?: string;
    repetitions?: string;
    iterations?: string;
    seed?: string;
    component?: string;
  },
) {
  if (Boolean(target) === Boolean(all)) {
    throw new Error('Select one skill, or use --all with run or triggers');
  }
  const skills = repositorySkills();
  const selected = all ? skills : skills.filter(({ name }) => name === target);
  if (!selected.length) {
    throw new Error(
      target
        ? `Unknown repository skill: ${target}`
        : 'No repository skills found',
    );
  }
  if (
    !model ||
    !/^[^/\s]+\/\S+$/.test(model) ||
    /[\p{Cc}\p{Bidi_Control}]/u.test(model)
  ) {
    throw new Error(
      'Live runs require --model <provider/id> or EVAL_MODEL in .env',
    );
  }
  if (
    component !== undefined &&
    (command !== 'run' ||
      all ||
      (component !== 'instructions' && component !== 'references'))
  ) {
    throw new Error('Choose instructions or references for one quality suite');
  }
  if (command === 'run') {
    if (
      component === 'references' &&
      !readdirSync(selected[0]?.dir ?? '', { withFileTypes: true }).some(
        (entry) =>
          entry.name === 'references' &&
          entry.isDirectory() &&
          readdirSync(join(selected[0]?.dir ?? '', entry.name), {
            recursive: true,
            withFileTypes: true,
          }).some((file) => file.isFile()),
      )
    ) {
      throw new Error('This skill has no references to compare');
    }
    return {
      command,
      component,
      model,
      suites: selected.map((skill) => ({ skill, cases: qualityCases(skill) })),
    } as const;
  }
  return {
    command,
    model,
    skills,
    suites: selected.map((skill) => ({
      skill,
      cases: triggerCases(skill, command === 'improve'),
    })),
    repetitions: integer(repetitions, 'repetitions', 1, 25),
    iterations: integer(iterations, 'iterations', 1, 10),
    seed: integer(seed, 'seed', 0, 4_294_967_295),
  } as const;
}

export type LiveOptions = ReturnType<typeof liveOptions>;
