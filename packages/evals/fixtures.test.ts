import { checkedResources } from '@devastion/resources/validation';
import { expect, test } from 'vitest';

import { qualityCases, repositorySkills, triggerCases } from './fixtures.ts';
import { readSkill } from './stage.ts';

const skills = checkedResources().filter(({ kind }) => kind === 'skills');

test.for(skills)(
  '$owner/$name is model-invocable and supports skill evaluations',
  ({ name, path }) => {
    expect(readSkill(path)).toMatchObject({ name });

    const skill = { name, dir: path };
    expect(qualityCases(skill).length).toBeGreaterThan(0);
    expect(triggerCases(skill, true).length).toBeGreaterThanOrEqual(4);
  },
);

test('live evaluations discover only enabled domain skills', () => {
  const expected = new Set(
    skills.filter(({ enabled }) => enabled).map(({ name }) => name),
  );
  expect(new Set(repositorySkills().map(({ name }) => name))).toEqual(expected);
});
