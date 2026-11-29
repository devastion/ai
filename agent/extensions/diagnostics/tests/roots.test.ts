/* oxlint-disable eslint/func-style, typescript/explicit-function-return-type -- the fake fs is a small builder over a files map; its `read` branches on presence */
import { describe, expect, it } from 'vitest';

import { findRoot } from '../src/roots.ts';

const fsOf = (files: Record<string, string>) => ({
  exists: (p: string) => p in files,
  read: (p: string) => files[p],
});

describe('findRoot', () => {
  it('finds the nearest marker at or above the file', () => {
    const fs = fsOf({ '/repo/tsconfig.json': '', '/repo/pkg/tsconfig.json': '' });
    expect(findRoot('/repo/pkg/src/a.ts', ['tsconfig.json'], '/repo', fs)).toBe('/repo/pkg');
    expect(findRoot('/repo/src/a.ts', ['tsconfig.json'], '/repo', fs)).toBe('/repo');
  });

  it('does not go above the limit', () => {
    const fs = fsOf({ '/tsconfig.json': '' });
    expect(findRoot('/repo/a.ts', ['tsconfig.json'], '/repo', fs)).toBeUndefined();
  });

  it('refuses a file outside the limit', () => {
    const fs = fsOf({ '/other/tsconfig.json': '' });
    expect(findRoot('/other/a.ts', ['tsconfig.json'], '/repo', fs)).toBeUndefined();
    expect(findRoot('/repo2/a.ts', ['tsconfig.json'], '/repo', fs)).toBeUndefined();
  });

  it('skips a marker the accept callback rejects', () => {
    const fs = fsOf({ '/repo/pyproject.toml': '[tool.ruff]', '/repo/sub/pyproject.toml': '[tool.pyright]' });
    const accept = (path: string, f: ReturnType<typeof fsOf>): boolean =>
      (f.read(path) ?? '').includes('[tool.pyright]');
    expect(findRoot('/repo/sub/a.py', ['pyproject.toml'], '/repo', fs, accept)).toBe('/repo/sub');
    expect(findRoot('/repo/a.py', ['pyproject.toml'], '/repo', fs, accept)).toBeUndefined();
  });
});
