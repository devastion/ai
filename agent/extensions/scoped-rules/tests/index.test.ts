import { describe, expect, it } from 'vitest';

import { GLOBAL_DIR, PROJECT_DIR, SQL_RULE, started } from './fake-pi.ts';

function rule(name: string): string {
  return `---\ndescription: ${name}\nglobs: ["**"]\n---\n${name.repeat(3400)}`;
}

const MARKER = '<rules file="sql.md"';

describe('reading and searching', () => {
  it('appends the rule to the first read of a matching path', async () => {
    const h = await started();
    const text = await h.read('migrations/001.sql');
    expect(text).toContain('output 1');
    expect([text.endsWith('- be reversible\n</rules>')]).toStrictEqual([true]);
    expect(text).toContain(`${MARKER} applies-to="migrations/**">`);
  });

  it('shows the rule once per branch', async () => {
    const h = await started();
    await h.read('migrations/001.sql');
    await expect(h.read('migrations/002.sql')).resolves.not.toContain(MARKER);
  });

  it('shows nothing for a path that does not match, an error or a missing path', async () => {
    const h = await started();
    await expect(h.read('src/a.ts')).resolves.not.toContain(MARKER);
    await expect(h.result('read', { path: 'a.sql' }, true)).resolves.not.toContain(MARKER);
    await expect(h.result('grep', { pattern: 'x' })).resolves.not.toContain(MARKER);
  });

  it.each(['grep', 'find', 'ls'])('triggers on %s with a matching path', async (tool) => {
    const h = await started();
    await expect(h.result(tool, { path: 'migrations' })).resolves.toContain(MARKER);
  });

  it('keeps structuredContent when it replaces the content', async () => {
    const h = await started();
    const patch = (await h.core.emit(
      'tool_result',
      {
        type: 'tool_result',
        toolName: 'read',
        input: { path: 'a.sql' },
        content: [],
        structuredContent: { k: 1 },
        isError: false,
      },
      h.ctx,
    )) as { structuredContent?: unknown };
    expect(patch.structuredContent).toStrictEqual({ k: 1 });
  });
});

describe('editing', () => {
  it('blocks the first edit of a matching path once, then allows the retry', async () => {
    const h = await started();
    const first = (await h.call('edit', { path: 'migrations/002.sql', edits: [] })) as {
      block: boolean;
      reason: string;
    };
    expect([first.block]).toStrictEqual([true]);
    expect(first.reason).toContain('Project rules apply to migrations/002.sql. Follow them, then retry:');
    expect(first.reason).toContain(MARKER);
    await h.turn();
    await expect(h.call('edit', { path: 'migrations/002.sql', edits: [] })).resolves.toBeUndefined();
  });

  it('blocks every matching edit of one turn with the rule, and allows all retries next turn', async () => {
    const h = await started();
    const first = (await h.call('edit', { path: 'a.sql', edits: [] })) as { reason: string };
    const second = (await h.call('write', { path: 'b.sql', content: '' })) as {
      block: boolean;
      reason: string;
    };
    expect([second.block]).toStrictEqual([true]);
    expect(first.reason).toContain(MARKER);
    expect(second.reason).toContain('Project rules apply to b.sql.');
    expect(second.reason).toContain(MARKER);
    expect(h.core.entries).toHaveLength(1);
    await h.turn();
    await expect(h.call('edit', { path: 'a.sql', edits: [] })).resolves.toBeUndefined();
    await expect(h.call('write', { path: 'b.sql', content: '' })).resolves.toBeUndefined();
  });

  it('blocks a nested edit without marking the rule as shown', async () => {
    const h = await started();
    const nested = (await h.call('edit', { path: 'a.sql', edits: [] }, 'parent')) as {
      block: boolean;
      reason: string;
    };
    expect([nested.block]).toStrictEqual([true]);
    expect(nested.reason).toContain(MARKER);
    expect(h.core.entries).toHaveLength(0);
    const top = (await h.call('edit', { path: 'a.sql', edits: [] })) as { block: boolean };
    expect([top.block]).toStrictEqual([true]);
  });

  it('neither appends nor marks the rule on a nested read result', async () => {
    const h = await started();
    const patch = await h.core.emit(
      'tool_result',
      {
        type: 'tool_result',
        toolName: 'read',
        input: { path: 'a.sql' },
        content: [],
        isError: false,
        parentToolCallId: 'parent',
      },
      h.ctx,
    );
    expect(patch).toBeUndefined();
    await expect(h.read('a.sql')).resolves.toContain(MARKER);
  });

  it('blocks a write the same way', async () => {
    const h = await started();
    const reply = (await h.call('write', { path: 'a.sql', content: '' })) as { block: boolean };
    expect([reply.block]).toStrictEqual([true]);
  });

  it('does not block an edit after the rule was shown by a read', async () => {
    const h = await started();
    await h.read('a.sql');
    await expect(h.call('edit', { path: 'b.sql', edits: [] })).resolves.toBeUndefined();
  });

  it('does not show the rule again on a read after a block', async () => {
    const h = await started();
    await h.call('edit', { path: 'a.sql', edits: [] });
    await expect(h.read('b.sql')).resolves.not.toContain(MARKER);
  });

  it('does not block a non-matching path or a bash call', async () => {
    const h = await started();
    await expect(h.call('edit', { path: 'src/a.ts', edits: [] })).resolves.toBeUndefined();
    await expect(h.call('bash', { command: 'psql -f a.sql' })).resolves.toBeUndefined();
  });

  it('records the block in the branch so the state survives a rebuild', async () => {
    const h = await started();
    await h.call('edit', { path: 'a.sql', edits: [] });
    h.syncEntries();
    await h.core.emit('session_tree', { type: 'session_tree' }, h.ctx);
    await expect(h.call('edit', { path: 'b.sql', edits: [] })).resolves.toBeUndefined();
  });
});

describe('compaction and navigation', () => {
  it('shows the rule again after a compaction', async () => {
    const h = await started();
    await h.read('migrations/001.sql');
    h.branch.push({ type: 'compaction', summary: 's' });
    await h.core.emit('session_compact', { type: 'session_compact' }, h.ctx);
    await expect(h.read('migrations/003.sql')).resolves.toContain(MARKER);
  });

  it('shows the rule again after navigating to a point before it was shown', async () => {
    const h = await started();
    await h.read('migrations/001.sql');
    h.branch.length = 0;
    await h.core.emit('session_tree', { type: 'session_tree' }, h.ctx);
    await expect(h.read('migrations/002.sql')).resolves.toContain(MARKER);
  });

  it('rebuilds the shown set on session_start', async () => {
    const h = await started();
    await h.read('migrations/001.sql');
    await h.start();
    await expect(h.read('migrations/002.sql')).resolves.not.toContain(MARKER);
  });
});

describe('loading', () => {
  it('uses only the project rule when both have the same file name', async () => {
    const h = await started({
      dirs: {
        [GLOBAL_DIR]: { 'sql.md': SQL_RULE },
        [PROJECT_DIR]: { 'sql.md': '---\ndescription: p\nglobs: ["db/**"]\n---\nproject body' },
      },
    });
    await expect(h.read('migrations/001.sql')).resolves.not.toContain(MARKER);
    await expect(h.read('db/x.txt')).resolves.toContain('project body');
  });

  it('does not load project rules in an untrusted project', async () => {
    const h = await started({
      trusted: false,
      dirs: { [PROJECT_DIR]: { 'sql.md': SQL_RULE } },
    });
    await expect(h.read('migrations/001.sql')).resolves.not.toContain(MARKER);
  });

  it('warns once for a rule without description and never throws', async () => {
    const h = await started({
      dirs: { [GLOBAL_DIR]: { 'bad.md': '---\nglobs: ["**"]\n---\nx', 'sql.md': SQL_RULE } },
    });
    expect(h.notifications).toHaveLength(1);
    expect(h.notifications[0]?.type).toBe('warning');
    expect(h.notifications[0]?.message).toContain('bad.md');
  });

  it('truncates a rule over 4 KB with one warning', async () => {
    const big = `---\ndescription: big\nglobs: ["**"]\n---\n${'x'.repeat(5000)}`;
    const h = await started({ dirs: { [GLOBAL_DIR]: { 'big.md': big } } });
    expect(h.notifications).toHaveLength(1);
    expect(h.notifications[0]?.message).toContain('big.md');
  });

  it('caps the combined block of three matching rules at 8 KB', async () => {
    const h = await started({
      dirs: { [GLOBAL_DIR]: { 'a.md': rule('a'), 'b.md': rule('b'), 'c.md': rule('c') } },
    });
    const text = await h.read('x.txt');
    const block = text.slice(text.indexOf('<rules'));
    expect(Buffer.byteLength(block)).toBeLessThanOrEqual(8192);
    expect(block).toContain('file="a.md"');
    expect(block).toContain('file="b.md"');
    expect(block).toContain('file="c.md"');
    expect(block).toContain('[truncated]');
  });
});

describe('/rules', () => {
  it('lists rules with source, globs, description and shown state', async () => {
    const h = await started();
    await h.command('');
    expect(h.last()).toContain('sql.md (global) not shown');
    expect(h.last()).toContain('globs: migrations/**, **/*.sql');
    expect(h.last()).toContain('SQL rules');
    await h.read('a.sql');
    await h.command('');
    expect(h.last()).toContain('sql.md (global) shown');
  });

  it('reports skipped files in the list', async () => {
    const h = await started({ dirs: { [GLOBAL_DIR]: { 'bad.md': 'no frontmatter' } } });
    await h.command('');
    expect(h.last()).toContain('skipped: scoped-rules: skipped global rule bad.md');
  });

  it('says so when there are no rules', async () => {
    const h = await started({ dirs: {} });
    await h.command('');
    expect(h.last()).toBe('scoped-rules: no rules');
  });

  it('checks which rules match a path', async () => {
    const h = await started();
    await h.command('check migrations/001.sql');
    expect(h.last()).toContain('sql.md (global) via migrations/**');
    await h.command('check src/a.ts');
    expect(h.last()).toBe('scoped-rules: no rule matches src/a.ts');
    await h.command('check');
    expect(h.last()).toBe('Usage: /rules check <path>');
  });

  it('reloads rule files', async () => {
    const h = await started({ dirs: {} });
    h.dirs[GLOBAL_DIR] = { 'sql.md': SQL_RULE };
    await h.command('reload');
    expect(h.last()).toBe('scoped-rules: reloaded 1 rule(s)');
    await expect(h.read('a.sql')).resolves.toContain(MARKER);
  });

  it('completes the subcommands', async () => {
    const h = await started();
    await expect(h.core.completions('rules', 'r')).resolves.toStrictEqual([
      { value: 'reload', label: 'reload', description: 'Reload rule files' },
    ]);
  });
});
