import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { findOnPath, toolPath } from './index.ts';

describe('findOnPath', () => {
  it('skips empty entries and returns the first accepted candidate, preserving relative entries', () => {
    const first = join('/first', 'tool');
    const second = join('relative', 'tool');
    const isExecutable = vi.fn<(candidate: string) => boolean>((candidate) => candidate !== first);
    const path = ['', '/first', '', 'relative', '/last'].join(delimiter);

    expect(findOnPath('tool', path, isExecutable)).toBe(second);
    expect(isExecutable.mock.calls).toStrictEqual([[first], [second]]);
  });

  it.each([undefined, '', delimiter])('does not search cwd when PATH is %j', (path) => {
    const isExecutable = vi.fn<(candidate: string) => boolean>(() => true);

    expect(findOnPath('tool', path, isExecutable)).toBeUndefined();
    expect(isExecutable).not.toHaveBeenCalled();
  });
});

describe('toolPath', () => {
  const saved = process.env['HOME'];

  afterEach(() => {
    if (saved === undefined) {
      delete process.env['HOME'];
    } else {
      process.env['HOME'] = saved;
    }
  });

  it('drops a leading @', () => {
    expect(toolPath('@a.ts', '/repo')).toBe('/repo/a.ts');
  });

  it('expands ~ with the home directory read at call time', () => {
    process.env['HOME'] = '/tmp/fake-home';

    expect(toolPath('~', '/repo')).toBe(homedir());
    expect(toolPath('~/x', '/repo')).toBe(join(homedir(), 'x'));
  });

  it('converts file:// URLs', () => {
    expect(toolPath('file:///repo/gen/a.ts', '/other')).toBe('/repo/gen/a.ts');
  });

  it('normalises Unicode spaces', () => {
    expect(toolPath('my\u00A0file.ts', '/repo')).toBe('/repo/my file.ts');
  });

  it('keeps an absolute path', () => {
    expect(toolPath('/abs/a.ts', '/repo')).toBe('/abs/a.ts');
  });

  it('resolves a relative path against cwd', () => {
    expect(toolPath('src/../a.ts', '/repo')).toBe('/repo/a.ts');
  });
});
