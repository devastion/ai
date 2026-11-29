import { homedir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { toolPath } from './index.ts';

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
