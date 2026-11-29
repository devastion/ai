/* oxlint-disable vitest/prefer-to-be-truthy -- vitest/prefer-strict-boolean-matchers asks for toBe(true) and toBe(false), which these two rules forbid */
import { describe, expect, it } from 'vitest';

import { HOME_MARKER, mapPath, protectTilde } from '../src/paths.ts';

const context = { localCwd: '/Users/me/proj', remoteCwd: '/srv/app' };

describe('mapPath', () => {
  it('resolves a relative path against the remote cwd', () => {
    expect(mapPath('src/a.ts', context)).toBe('/srv/app/src/a.ts');
  });

  it('maps a path under the local cwd to the same place under the remote cwd', () => {
    expect(mapPath('/Users/me/proj/src/a.ts', context)).toBe('/srv/app/src/a.ts');
    expect(mapPath('/Users/me/proj', context)).toBe('/srv/app');
  });

  it('does not map a directory that only shares a string prefix', () => {
    expect(mapPath('/Users/me/proj-other/x', context)).toBe('/Users/me/proj-other/x');
  });

  it('leaves other absolute paths alone', () => {
    expect(mapPath('/etc/hosts', context)).toBe('/etc/hosts');
  });

  it('leaves ~ for the remote shell', () => {
    expect(mapPath('~', context)).toBe('~');
    expect(mapPath('~/x', context)).toBe('~/x');
  });

  it('turns the protected home marker back into ~', () => {
    expect(mapPath(protectTilde('~/x/y'), context)).toBe('~/x/y');
    expect(mapPath(protectTilde('~'), context)).toBe('~');
    expect(protectTilde('/etc/hosts')).toBe('/etc/hosts');
    expect(protectTilde('~/x').startsWith(HOME_MARKER)).toBe(true);
  });

  it('handles a local cwd with a trailing slash', () => {
    expect(mapPath('/Users/me/proj/a', { ...context, localCwd: '/Users/me/proj/' })).toBe('/srv/app/a');
  });
});
