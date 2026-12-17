import { checkedResources } from '@devastion/resources/validation';
import { loadSkillsFromDir } from '@earendil-works/pi-coding-agent';
import { expect, test } from 'vitest';

import { qualityCases, repositorySkills, triggerCases } from './fixtures.ts';

const skills = checkedResources().filter(({ kind }) => kind === 'skills');

test.for(skills)(
  '$owner/$name loads in Pi and supports skill evaluations',
  ({ name, path }) => {
    const { skills: loaded, diagnostics } = loadSkillsFromDir({
      dir: path,
      source: 'tests',
    });
    expect(diagnostics).toEqual([]);
    expect(loaded).toMatchObject([{ name, disableModelInvocation: false }]);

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
