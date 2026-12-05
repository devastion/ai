/* oxlint-disable eslint/func-style, unicorn/max-nested-calls -- the context builder is a small helper; expectations nest resolveBin calls on purpose */
import { delimiter } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveBin } from '../src/resolve-bin.ts';

const ctx = (bins: string[], extra: { trusted?: boolean; PATH?: string } = {}) => ({
  fs: { isExecutable: (p: string) => bins.includes(p), realpath: (p: string) => p },
  env: { PATH: extra.PATH ?? '' },
  cwd: '/repo',
  trusted: extra.trusted ?? true,
});

describe('resolveBin', () => {
  it('finds node_modules/.bin in a parent directory', () => {
    expect(resolveBin('tsc', '/repo/pkg', ctx(['/repo/node_modules/.bin/tsc']))).toBe('/repo/node_modules/.bin/tsc');
  });

  it('prefers node_modules, then .venv, then PATH', () => {
    const all = ['/repo/node_modules/.bin/x', '/repo/.venv/bin/x', '/usr/bin/x'];

    expect(resolveBin('x', '/repo', ctx(all, { PATH: '/usr/bin' }))).toBe('/repo/node_modules/.bin/x');
    expect(resolveBin('x', '/repo', ctx(all.slice(1), { PATH: '/usr/bin' }))).toBe('/repo/.venv/bin/x');
    expect(resolveBin('x', '/repo', ctx(all.slice(2), { PATH: '/usr/bin' }))).toBe('/usr/bin/x');
  });

  it('returns undefined when nothing resolves', () => {
    expect(resolveBin('tsc', '/repo', ctx([]))).toBeUndefined();
  });

  it('ignores relative PATH entries and canonical targets inside an untrusted project', () => {
    const PATH = ['relative', '/external-alias', '/safe-alias'].join(delimiter);
    const context = ctx(['/safe/relative/tsc', '/real/repo/bin/tsc', '/safe/tsc'], { trusted: false, PATH });
    const canonical = new Map([
      ['/repo', '/real/repo'],
      ['relative/tsc', '/safe/relative/tsc'],
      ['/external-alias/tsc', '/real/repo/bin/tsc'],
      ['/safe-alias/tsc', '/safe/tsc'],
    ]);

    expect(
      resolveBin('tsc', '/repo', {
        ...context,
        fs: { ...context.fs, realpath: (path) => canonical.get(path) },
      }),
    ).toBe('/safe/tsc');
  });

  it('ignores binaries inside an untrusted project', () => {
    const bins = ['/repo/node_modules/.bin/tsc', '/repo/tools/tsc', '/usr/bin/tsc'];
    const PATH = ['/repo/tools', '/usr/bin'].join(delimiter);

    expect(resolveBin('tsc', '/repo', ctx(bins, { trusted: false, PATH }))).toBe('/usr/bin/tsc');
    expect(resolveBin('tsc', '/repo', ctx(bins.slice(0, 2), { trusted: false, PATH }))).toBeUndefined();
  });
});
