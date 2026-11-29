import { describe, expect, it } from 'vitest';

import { buildArgv, buildJudgeArgv, buildPrompt, parseSkillName } from '../src/argv.ts';

const base = { model: 'sonnet:high', extensions: 'none' as const, extraArgs: [] };

describe('argv', () => {
  it('#1 without_skill: --no-skills, no --skill', () => {
    const argv = buildArgv('without_skill', undefined, base);
    expect(argv).toStrictEqual([
      '--mode',
      'json',
      '--no-session',
      '--model',
      'sonnet:high',
      '--no-skills',
      '--no-extensions',
    ]);
  });

  it('#2 with_skill: --no-skills --skill <dir>', () => {
    const argv = buildArgv('with_skill', '/s/ts-node', base);
    const i = argv.indexOf('--no-skills');
    expect(argv.slice(i, i + 3)).toStrictEqual(['--no-skills', '--skill', '/s/ts-node']);
  });

  it('with_skill without a dir throws', () => {
    expect(() => buildArgv('with_skill', undefined, base)).toThrow(/requires a skill directory/u);
  });

  it('#17 extensions list: --no-extensions then -e per entry', () => {
    const argv = buildArgv('without_skill', undefined, { ...base, extensions: ['./x', '/abs/y'] });
    expect(argv.slice(-5)).toStrictEqual(['--no-extensions', '-e', './x', '-e', '/abs/y']);
  });

  it('extensions default: no extension flags', () => {
    const argv = buildArgv('without_skill', undefined, { ...base, extensions: 'default' });
    expect(argv).not.toContain('--no-extensions');
    expect(argv).not.toContain('-e');
  });

  it('thinking and extraArgs are appended in order', () => {
    const argv = buildArgv('without_skill', undefined, {
      ...base,
      thinking: 'low',
      extraArgs: ['--foo', 'bar'],
    });
    expect(argv.slice(-4)).toStrictEqual(['--thinking', 'low', '--foo', 'bar']);
  });

  it('#18 force invocation prefixes /skill:<name> only in with_skill', () => {
    expect(buildPrompt('do it', 'with_skill', 'ts-node', 'force')).toBe('/skill:ts-node do it');
    expect(buildPrompt('do it', 'with_skill', 'ts-node', 'discover')).toBe('do it');
    expect(buildPrompt('do it', 'without_skill', undefined, 'force')).toBe('do it');
  });

  it('parseSkillName reads the upstream system header', () => {
    expect(parseSkillName('<skill name="ts-node">\n<description>x</description>')).toBe('ts-node');
    expect(parseSkillName('no header')).toBeUndefined();
    expect(parseSkillName(' <skill name="late">')).toBeUndefined();
  });

  it('judge argv disables tools, skills and extensions', () => {
    expect(buildJudgeArgv('haiku')).toStrictEqual([
      '--print',
      '--no-session',
      '--no-tools',
      '--no-skills',
      '--no-extensions',
      '--model',
      'haiku',
    ]);
  });
});
