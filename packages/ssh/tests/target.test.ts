import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vite-plus/test';
import { parseTarget, remotePath, shellQuote } from '../src/target.ts';

describe('parseTarget', () => {
  it('takes a host with or without an absolute path', () => {
    expect(parseTarget('user@host')).toEqual({
      host: 'user@host',
      path: undefined,
    });
    expect(parseTarget('user@host:/srv/app')).toEqual({
      host: 'user@host',
      path: '/srv/app',
    });
  });

  it('rejects a relative path, an empty target and spaces', () => {
    expect(parseTarget('host:relative')).toBeUndefined();
    expect(parseTarget('')).toBeUndefined();
    expect(parseTarget('user@host:/a b')).toBeUndefined();
  });
});

describe('remotePath', () => {
  const local = '/home/me/project';
  const remote = '/srv/app';

  it('maps the local working directory and paths under it to the remote one', () => {
    expect(remotePath(local, remote, local)).toBe('/srv/app');
    expect(remotePath(local, remote, `${local}/src/a.ts`)).toBe(
      '/srv/app/src/a.ts',
    );
  });

  it('resolves relative paths against the remote working directory', () => {
    expect(remotePath(local, remote, 'src/a.ts')).toBe('/srv/app/src/a.ts');
    expect(remotePath(local, remote, '../etc/x')).toBe('/srv/etc/x');
  });

  it('keeps other absolute paths, including a sibling sharing the prefix', () => {
    expect(remotePath(local, remote, '/etc/hosts')).toBe('/etc/hosts');
    expect(remotePath(local, remote, `${local}2/a`)).toBe(`${local}2/a`);
  });
});

describe('shellQuote', () => {
  it('passes quotes, variables and command substitution through the shell literally', () => {
    const value = 'it\'s $HOME `id` $(id) \\ "x"';
    expect(
      execFileSync('bash', ['-c', `printf %s ${shellQuote(value)}`], {
        encoding: 'utf8',
      }),
    ).toBe(value);
  });
});
