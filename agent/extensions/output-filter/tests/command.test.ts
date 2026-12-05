import { describe, expect, it } from 'vitest';

import { isPassthrough, normalizeCommand } from '../src/command.ts';

describe('normalizeCommand', () => {
  it('strips cd, env, time and assignments', () => {
    expect(normalizeCommand('cd app && git diff')).toStrictEqual(['git', 'diff']);
    expect(normalizeCommand('cd "my app"; cd sub && env A=1 B=2 time cat x')).toStrictEqual(['cat', 'x']);
    expect(normalizeCommand('FOO=bar jq .a')).toStrictEqual(['jq', '.a']);
    expect(normalizeCommand('   ')).toStrictEqual([]);
  });
});

function verdicts(commands: readonly string[], extra: readonly string[] = []): string[] {
  return commands.map((command) => (isPassthrough(command, extra) ? 'pass' : 'filter'));
}

describe('isPassthrough', () => {
  it('passes data commands through', () => {
    const commands = [
      'cat package.json',
      'cd app && git diff',
      '/usr/bin/jq . a.json',
      'git -C repo show HEAD',
      'git log -p -3',
      'git blame a.ts',
    ];

    expect(verdicts(commands)).toStrictEqual(commands.map(() => 'pass'));
  });

  it('filters everything else', () => {
    const commands = ['npm install', 'git log --oneline', 'git status', 'git', ''];

    expect(verdicts(commands)).toStrictEqual(commands.map(() => 'filter'));
  });

  it('honours configured extra commands', () => {
    expect(verdicts(['bat file'], ['bat'])).toStrictEqual(['pass']);
    expect(verdicts(['bat file'])).toStrictEqual(['filter']);
  });
});
