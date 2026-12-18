import { expect, test } from 'vitest';

import { inferConvention, validatePlan } from './commit-plan.ts';

const changes = ['a', 'b'].map((path) => ({
  path,
  status: 'M',
  mode: '100644',
  oid: '123',
  from: undefined,
}));
const subject = 'Keep the reviewed files together in the proposed commit';
test('requires complete, disjoint staged file coverage before publishing', () => {
  const style = inferConvention([], 'main');
  const validate = (ids: Array<number>) =>
    validatePlan([{ ids, subject }], changes, false, style);
  expect(validate([1, 2])).toEqual([{ message: subject, changes }]);
  expect(() => validate([1])).toThrow(/every staged/);
  expect(() => validate([1, 1])).toThrow(/repeated/);
  expect(() => validate([1, 3])).toThrow(/unknown/);
});
test('ticket style requires an unambiguous branch ticket', () => {
  const history = ['ABC-123: one', 'ABC-124: two'];
  expect(inferConvention(history, 'feature/abc-42')).toEqual({
    style: 'repository',
    prefix: 'ABC-42: ',
  });
  expect(() => inferConvention(history, 'ABC-42-ABC-99')).toThrow(/one ticket/);
});
