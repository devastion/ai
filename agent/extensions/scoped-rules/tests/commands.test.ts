import { describe, expect, it, vi } from 'vitest';

import { GLOBAL_DIR, SQL_RULE, started } from './fake-pi.ts';

const MARKER = '<rules file="sql.md"';

describe('without a UI', () => {
  it('writes load warnings to stderr instead of notifying', async () => {
    const spy = vi.spyOn(console, 'error').mockReturnValue();
    try {
      const h = await started({
        hasUI: false,
        dirs: { [GLOBAL_DIR]: { 'bad.md': '---\nglobs: ["**"]\n---\nx' } },
      });

      expect(h.notifications).toHaveLength(0);
      // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
      expect(spy).toHaveBeenCalledOnce();
      expect(String(spy.mock.calls[0]?.[0])).toContain('bad.md');
    } finally {
      spy.mockRestore();
    }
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

  it('prints usage for an unknown subcommand', async () => {
    const h = await started();
    await h.command('bogus');

    expect(h.last()).toBe('Usage: /rules [check <path> | reload]');
  });

  it('passes the rest of the arguments to check verbatim', async () => {
    const h = await started();
    await h.command('check  my  dir/a.ts ');

    expect(h.last()).toBe('scoped-rules: no rule matches my  dir/a.ts');
  });

  it('lists truncation warnings apart from skipped files', async () => {
    const big = `---\ndescription: big\nglobs: ["**"]\n---\n${'x'.repeat(5000)}`;
    const h = await started({ dirs: { [GLOBAL_DIR]: { 'big.md': big, 'bad.md': 'no frontmatter' } } });
    await h.command('');

    expect(h.last()).toContain('warning: scoped-rules: global rule big.md');
    expect(h.last()).toContain('skipped: scoped-rules: skipped global rule bad.md');
  });
});
