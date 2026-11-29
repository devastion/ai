/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, typescript/prefer-readonly-parameter-types, vitest/no-conditional-in-test, unicorn/no-useless-undefined -- fixture builder takes a plain array; the Probe union needs a narrowing check */
import { describe, expect, it } from 'vitest';

import { buildProbe, parseProbe } from '../src/probe.ts';

function output(os: string, tools: string[], cwd = '/srv/app'): string {
  return [
    'Welcome to devbox',
    `pi-ssh-cwd:${cwd}`,
    `pi-ssh-os:${os}`,
    ...tools.map((tool) => `pi-ssh-tool:${tool}`),
  ].join('\n');
}

const ALL = ['base64', 'test', 'mkdir', 'mv', 'cat', 'file', 'rg', 'find', 'ls'];

describe('parseProbe', () => {
  it('accepts Linux with every tool and ignores login noise', () => {
    const probe = parseProbe(output('Linux', ALL));
    expect(probe).toMatchObject({ ok: true, cwd: '/srv/app', os: 'Linux' });
    expect(probe.ok && probe.tools.includes('rg') && probe.tools.includes('file')).toBe(true);
  });

  it('refuses an unsupported OS', () => {
    expect(parseProbe(output('MINGW64_NT', ALL))).toStrictEqual({
      ok: false,
      reason: 'ssh: unsupported remote OS MINGW64_NT',
    });
  });

  it('refuses when a required tool is missing', () => {
    const probe = parseProbe(
      output(
        'Linux',
        ALL.filter((tool) => tool !== 'mv'),
      ),
    );
    expect(probe).toStrictEqual({ ok: false, reason: 'ssh: remote lacks required tools: mv' });
  });

  it('accepts a remote without rg and file', () => {
    expect(parseProbe(output('Darwin', ['test', 'mkdir', 'mv', 'cat'])).ok).toBe(true);
  });

  it('refuses output without a working directory', () => {
    expect(parseProbe('nothing useful').ok).toBe(false);
  });
});

describe('buildProbe', () => {
  it('changes directory first when a path is given, and leaves ~ to the shell', () => {
    expect(buildProbe('~/src/my app')).toMatch(/^cd ~\/'src\/my app' \|\| exit 1\n/u);
  });

  it('does not change directory without a path', () => {
    expect(buildProbe(undefined)).not.toContain('cd ');
  });
});
