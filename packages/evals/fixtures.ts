import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverResources } from '@devastion/resources/discovery';
import { isRecord } from '@devastion/shared/json';

export const resultsRoot = fileURLToPath(
  new URL('../../apps/docs/evals/results/', import.meta.url),
);

export type Skill = { name: string; dir: string; owner?: string };
export type QualityCase = {
  id: number;
  prompt: string;
  expected_output: string;
};
export type TriggerCase = { query: string; should_trigger: boolean };

export function repositorySkills(): Array<Skill> {
  return discoverResources()
    .filter((item) => item.enabled && item.kind === 'skills')
    .map(({ name, path, owner }) => ({ name, dir: path, owner }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function fixture<T>(
  skill: Skill,
  name: string,
  parse: (value: unknown) => T,
): T {
  const path = join(skill.dir, 'evals', name);
  try {
    return parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    throw new Error(
      `${path}: ${error instanceof Error ? error.message : String(error)}`,
      {
        cause: error,
      },
    );
  }
}

export function qualityCases(skill: Skill): Array<QualityCase> {
  return fixture(skill, 'evals.json', (value) => {
    if (
      !isRecord(value) ||
      value.skill_name !== skill.name ||
      !Array.isArray(value.evals) ||
      !value.evals.length
    ) {
      throw new Error(
        `expected skill_name ${skill.name} and a nonempty evals array`,
      );
    }
    const ids = new Set<number>();
    return value.evals.map((item: unknown, index: number) => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'number' ||
        !Number.isSafeInteger(item.id) ||
        ids.has(item.id) ||
        !nonblank(item.prompt) ||
        !nonblank(item.expected_output)
      ) {
        throw new Error(
          `evals[${index}] requires a unique integer id, prompt and expected_output`,
        );
      }
      ids.add(item.id);
      return {
        id: item.id,
        prompt: item.prompt,
        expected_output: item.expected_output,
      };
    });
  });
}

export function triggerCases(
  skill: Skill,
  improve: boolean,
): Array<TriggerCase> {
  return fixture(skill, 'triggers.json', (value) => {
    if (!Array.isArray(value) || !value.length) {
      throw new Error('expected a nonempty trigger array');
    }
    const queries = new Set<string>();
    const cases = value.map((item: unknown, index: number) => {
      if (
        !isRecord(item) ||
        !nonblank(item.query) ||
        typeof item.should_trigger !== 'boolean' ||
        queries.has(item.query.trim())
      ) {
        throw new Error(
          `entry ${index} requires a distinct query and boolean should_trigger`,
        );
      }
      queries.add(item.query.trim());
      return { query: item.query, should_trigger: item.should_trigger };
    });
    const minimum = improve ? 2 : 1;
    if (
      [true, false].some(
        (label) =>
          cases.filter((item) => item.should_trigger === label).length <
          minimum,
      )
    ) {
      throw new Error(
        `need at least ${minimum} distinct queries for each label${improve ? ' to split training and holdout' : ''}`,
      );
    }
    return cases;
  });
}
