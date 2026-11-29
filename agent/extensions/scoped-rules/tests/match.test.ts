import { homedir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { matchRules, relativeTo, toolPath } from '../src/match.ts';
import type { Rule } from '../src/match.ts';

function rule(file: string, ...globs: string[]): Rule {
  return { file, source: 'global', description: file, globs, body: file };
}

const RULES = [rule('sql.md', 'migrations/**', '**/*.sql'), rule('a-gen.md', 'gen/**')];

describe('relativeTo', () => {
  it('resolves relative and absolute paths against cwd', () => {
    expect(relativeTo('/repo', 'src/a.ts')).toBe('src/a.ts');
    expect(relativeTo('/repo', './src/a.ts')).toBe('src/a.ts');
    expect(relativeTo('/repo', '/repo/src/a.ts')).toBe('src/a.ts');
  });

  it('returns undefined for cwd itself and for paths outside it', () => {
    expect(relativeTo('/repo', '.')).toBeUndefined();
    expect(relativeTo('/repo', '/elsewhere/a.sql')).toBeUndefined();
    expect(relativeTo('/repo', '../a.sql')).toBeUndefined();
  });
});

describe('matchRules', () => {
  it('matches a directory glob and reports the glob that matched', () => {
    const [match] = matchRules(RULES, '/repo', 'migrations/001.sql');
    expect(match?.rule.file).toBe('sql.md');
    expect(match?.glob).toBe('migrations/**');
  });

  it('matches a suffix glob at any depth, including the top level', () => {
    expect(matchRules(RULES, '/repo', 'db/x/y.sql')[0]?.glob).toBe('**/*.sql');
    expect(matchRules(RULES, '/repo', 'y.sql')[0]?.glob).toBe('**/*.sql');
  });

  it('matches an absolute path inside cwd', () => {
    expect(matchRules(RULES, '/repo', '/repo/gen/a.ts').map((m) => m.rule.file)).toStrictEqual(['a-gen.md']);
  });

  it('returns several matches in file-name order', () => {
    const rules = [rule('z.md', '**'), rule('b.md', '**/*.sql')];
    expect(matchRules(rules, '/repo', 'a.sql').map((m) => m.rule.file)).toStrictEqual(['b.md', 'z.md']);
  });

  it('matches nothing for unrelated or outside paths', () => {
    expect(matchRules(RULES, '/repo', 'src/a.ts')).toStrictEqual([]);
    expect(matchRules(RULES, '/repo', '/other/a.sql')).toStrictEqual([]);
  });
});

describe('matchRules on directories', () => {
  it('matches a directory path against a `dir/**` glob', () => {
    expect(matchRules(RULES, '/repo', 'migrations')[0]?.rule.file).toBe('sql.md');
  });
});

describe('toolPath', () => {
  it('drops a leading @, converts file:// and expands ~ like pi', () => {
    expect(toolPath('@src/a.ts', '/repo')).toBe('/repo/src/a.ts');
    expect(toolPath('file:///repo/gen/a.ts', '/other')).toBe('/repo/gen/a.ts');
    expect(toolPath('~/x.sql', '/repo')).toBe(`${homedir()}/x.sql`);
    expect(toolPath('~', '/repo')).toBe(homedir());
  });

  it('matches rules through those forms', () => {
    for (const path of ['@migrations/1.sql', 'file:///repo/migrations/1.sql', '/repo/migrations/1.sql']) {
      expect(matchRules(RULES, '/repo', path)[0]?.rule.file).toBe('sql.md');
    }
  });
});
