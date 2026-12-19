import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isReadOnlyTool, readOnlyToolNames } from '../../lib/router-logic.ts';

function fakeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'ro-tools-'));
  mkdirSync(join(root, 'domains/research/extensions'), { recursive: true });
  mkdirSync(join(root, 'apps/pi/extensions'), { recursive: true });
  writeFileSync(join(root, 'domains/research/extensions/web.ts'), '');
  writeFileSync(join(root, 'apps/pi/extensions/context.ts'), '');
  return root;
}

describe('isReadOnlyTool', () => {
  it('allows built-in read tools only from builtin', () => {
    expect(isReadOnlyTool('read', { source: 'builtin' })).toBe(true);
    expect(isReadOnlyTool('read', { source: 'x', path: '/x.ts' })).toBe(false);
    expect(isReadOnlyTool('bash', { source: 'builtin' })).toBe(false);
  });

  it('allows research tools from their owner file, also via symlink', () => {
    const root = fakeRoot();
    const web = join(root, 'domains/research/extensions/web.ts');
    const link = join(root, 'link.ts');
    symlinkSync(web, link);
    expect(isReadOnlyTool('web_fetch', { source: 'r', path: web }, root)).toBe(
      true,
    );
    expect(isReadOnlyTool('github', { source: 'r', path: link }, root)).toBe(
      true,
    );
  });

  it('blocks research names from other files', () => {
    const root = fakeRoot();
    const context = join(root, 'apps/pi/extensions/context.ts');
    expect(
      isReadOnlyTool('web_fetch', { source: 'r', path: context }, root),
    ).toBe(false);
    expect(isReadOnlyTool('web_fetch', undefined, root)).toBe(false);
  });

  it('trusts the real owner file in this repository', () => {
    const web = fileURLToPath(
      new URL(
        '../../../../domains/research/extensions/web.ts',
        import.meta.url,
      ),
    );
    expect(isReadOnlyTool('web_search', { source: 'r', path: web })).toBe(true);
  });

  it('lists every allowed name', () => {
    expect(readOnlyToolNames).toEqual([
      'read',
      'grep',
      'find',
      'ls',
      'web_search',
      'web_fetch',
      'github',
      'context_search',
      'context_get',
    ]);
  });
});
