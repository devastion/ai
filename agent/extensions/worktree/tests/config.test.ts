import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG, loadConfig, parseConfig } from '../src/config.ts';

describe('worktree config', () => {
  it('uses defaults for a missing file', async () => {
    const result = await loadConfig('/nonexistent/worktree.json');

    expect(result).toStrictEqual({ config: DEFAULT_CONFIG, warnings: [] });
  });

  it('reads valid keys and drops invalid ones with a warning', () => {
    const result = parseConfig({ root: '/r', branchPrefix: '', setup: [['npm', 'ci']], copy: ['a', 1] }, 'f');

    expect(result.config).toStrictEqual({
      root: '/r',
      branchPrefix: 'wt/',
      setup: [['npm', 'ci']],
      copy: [],
    });
    expect(result.warnings).toStrictEqual([
      'worktree: f: invalid branchPrefix, using the default',
      'worktree: f: invalid copy, using the default',
    ]);
  });

  it('warns about an unreadable JSON file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wt-cfg-'));
    writeFileSync(join(dir, 'w.json'), '{');
    const result = await loadConfig(join(dir, 'w.json'));
    rmSync(dir, { recursive: true, force: true });

    expect(result.config).toStrictEqual(DEFAULT_CONFIG);
    expect(result.warnings).toHaveLength(1);
  });
});
