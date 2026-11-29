/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, vitest/prefer-to-be -- boolean results are asserted with toStrictEqual on the value */
import { describe, expect, it } from 'vitest';

import { isReadOnlyCommand } from '../src/readonly.ts';

describe('isReadOnlyCommand', () => {
  it.each([
    'ls -la',
    'cat package.json | head -5',
    'git status && git log --oneline',
    'grep -rn foo src 2>/dev/null',
    'find . -name "*.ts"',
    'echo hi',
    'sed -n 1,5p file',
    'ls 2>&1',
  ])('allows %s', (command) => {
    expect(isReadOnlyCommand(command)).toStrictEqual(true);
  });

  it.each([
    'rm -rf dist',
    'echo hi > out.txt',
    'cat a >> b',
    'ls && rm x',
    'find . -delete',
    'find . -exec rm {} ;',
    'sed -i s/a/b/ file',
    'git commit -m x',
    'git',
    'pnpm test',
    'echo $(touch x)',
    'ls | xargs rm',
    'sort -o out in',
    'echo "unterminated',
  ])('treats %s as mutating', (command) => {
    expect(isReadOnlyCommand(command)).toStrictEqual(false);
  });
});
