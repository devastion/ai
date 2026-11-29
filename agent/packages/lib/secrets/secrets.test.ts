/* oxlint-disable vitest/prefer-to-be-falsy, vitest/prefer-to-be -- boolean results are asserted with toStrictEqual on the value */
import { describe, expect, it } from 'vitest';

import { secretGitignoreLines } from './index.ts';

describe('secretGitignoreLines', () => {
  const lines = secretGitignoreLines();

  it('turns any-depth globs into gitignore names', () => {
    expect(lines).toStrictEqual(
      expect.arrayContaining([
        '.env',
        '.env.*',
        '*.pem',
        '*.key',
        'id_rsa*',
        'id_ed25519*',
        '*.p12',
        '*.pfx',
        '.npmrc',
        '.pypirc',
        '.netrc',
        '.git-credentials',
      ]),
    );
  });

  it('skips home-relative globs', () => {
    expect(lines.some((line) => line.includes('~'))).toStrictEqual(false);
  });

  it('re-includes the example files last', () => {
    expect(lines.slice(-3)).toStrictEqual(['!.env.example', '!.env.sample', '!.env.template']);
  });
});
