import { describe, expect, it } from 'vitest';

import { GLOBAL_DIR, OBJECT_SCHEMA, started, VALID_SUMMARY } from './fake-pi.ts';
import type { Harness } from './fake-pi.ts';

const OUT = '/repo/out.json';
const FILE = '/repo/x/summary.json';

function active(h: Harness): 'on' | 'off' {
  return h.core.activeTools.includes('structured_output') ? 'on' : 'off';
}

function branchEntry(data: Record<string, unknown>): unknown {
  return { type: 'custom', customType: 'structured-output:schema', data };
}

describe('structured-output failed --schema', () => {
  it('keeps output off and the failure file when the branch selected a schema', async () => {
    const h = await started({
      flags: { schema: 'typo', 'structured-out': 'out.json' },
      branch: [branchEntry({ name: 'summary' })],
    });
    const failure = { ok: false, schema: 'typo', error: 'structured-output: --schema: no schema named typo' };

    expect(h.written(OUT)).toStrictEqual(failure);
    expect(active(h)).toBe('off');
    expect(h.core.entries).toStrictEqual([]);

    await h.prompt();

    await expect(h.beforeSettle()).resolves.toBeUndefined();

    await h.settled();

    expect(h.written(OUT)).toStrictEqual(failure);
  });

  it('keeps output off and the file unchanged when the branch changes after start', async () => {
    const h = await started({
      flags: { schema: 'typo', 'structured-out': 'out.json' },
      branch: [branchEntry({ name: 'summary' })],
    });
    const before = h.writes.get(OUT);
    await h.tree();

    expect(active(h)).toBe('off');
    expect(h.writes.get(OUT)).toBe(before);
  });

  it('without --structured-out, the first tree() restores the branch schema', async () => {
    const h = await started({
      flags: { schema: 'typo' },
      branch: [branchEntry({ name: 'summary' })],
    });

    expect(active(h)).toBe('off');

    await h.tree();

    expect(active(h)).toBe('on');
  });

  it('an explicit /schema choice replaces the failed flag, and tree() keeps it', async () => {
    const h = await started({
      flags: { schema: 'typo', 'structured-out': 'out.json' },
      branch: [branchEntry({ name: 'summary' })],
    });
    await h.command('summary');

    expect(active(h)).toBe('on');

    await h.tree();

    expect(active(h)).toBe('on');
  });
});

function warningCount(h: Harness): number {
  return h.notifications.filter((n) => n.type === 'warning').length;
}

describe('structured-output selection changes during a run', () => {
  it('keeps the tool active after /schema off until the run settles', async () => {
    const h = await started({ flags: { schema: 'summary' } });
    await h.prompt();
    await h.command('off');

    expect(active(h)).toBe('on');

    await h.settled();

    expect(active(h)).toBe('off');
  });

  it('does not reactivate the tool after three rejected calls on a mid-run /schema', async () => {
    const h = await started({
      files: { [`${GLOBAL_DIR}/verdict.json`]: OBJECT_SCHEMA },
      flags: { schema: 'summary' },
    });
    await h.prompt();
    await h.end(true);
    await h.end(true);
    await h.end(true);

    expect(active(h)).toBe('off');

    await h.command('verdict');

    expect(active(h)).toBe('off');

    await h.settled();

    expect(active(h)).toBe('on');
  });

  it('warns again for a missing schema when a later branch names it', async () => {
    const h = await started({ branch: [branchEntry({ name: 'gone' })] });
    await h.tree();

    expect(warningCount(h)).toBe(1);

    await h.command('summary');
    h.core.entries.push({ type: 'structured-output:schema', data: { name: 'gone' } });
    await h.tree();

    expect(warningCount(h)).toBe(2);
    expect(active(h)).toBe('off');
  });
});

describe('structured-output file schema named like a built-in', () => {
  it('keeps the built-in reachable by name and lists both', async () => {
    const h = await started({ files: { [FILE]: OBJECT_SCHEMA } });
    await h.command('./x/summary.json');

    expect(h.tool()?.parameters).toMatchObject({ required: ['verdict'] });

    await h.command('');
    const listing = h.messages().at(-1) ?? '';

    expect(listing).toContain('  summary (built-in)');
    expect(listing).toContain('* summary (file)');

    await h.command('summary');

    expect(h.tool()?.parameters).toMatchObject({ required: ['headline', 'summary', 'actionItems'] });
  });

  it('gives a name-only branch entry the built-in after a file selection', async () => {
    const h = await started({ files: { [FILE]: OBJECT_SCHEMA } });
    await h.command('./x/summary.json');
    h.core.entries.push({ type: 'structured-output:schema', data: { name: 'summary' } });
    await h.tree();

    expect(h.tool()?.parameters).toMatchObject({ required: ['headline', 'summary', 'actionItems'] });
    expect(active(h)).toBe('on');
  });
});

describe('structured-output tool between and during runs', () => {
  it('answers a custom-message run with a plain message', async () => {
    const h = await started({ flags: { schema: 'summary' } });
    await h.core.emit('before_agent_start', { messageType: 'custom' }, h.ctx());
    const reply = await h.call(VALID_SUMMARY);

    expect(JSON.stringify(reply['content'])).toContain('No structured result is needed for this run.');
    expect(reply['isError']).toBeUndefined();
    expect(reply['terminate']).toBeUndefined();

    await h.settled();

    expect(h.writes.size).toBe(0);

    await h.prompt();

    await expect(h.beforeSettle()).resolves.toMatchObject({ continue: true });
  });

  it('validates against the schema the run started with after a mid-run /schema', async () => {
    const h = await started({
      files: { [`${GLOBAL_DIR}/verdict.json`]: OBJECT_SCHEMA },
      flags: { schema: 'summary', 'structured-out': 'out.json' },
    });
    await h.prompt();
    await h.command('verdict');

    expect(h.tool()?.parameters).toMatchObject({ required: ['headline', 'summary', 'actionItems'] });

    const reply = await h.call(VALID_SUMMARY);

    expect({ terminate: reply['terminate'] }).toStrictEqual({ terminate: true });

    await h.settled();

    expect(h.written(OUT)).toMatchObject({ ok: true, schema: 'summary' });

    await h.prompt();

    expect(h.tool()?.parameters).toMatchObject({ required: ['verdict'] });
  });
});

describe('structured-output reload and reserved names', () => {
  it('turns output off with a warning when the selected file is gone on reload', async () => {
    const h = await started({
      files: { [FILE]: OBJECT_SCHEMA },
      branch: [branchEntry({ name: 'summary', path: FILE })],
    });

    expect(active(h)).toBe('on');

    Reflect.deleteProperty(h.files, FILE);
    await h.start('reload');

    expect(active(h)).toBe('off');
    expect(h.messages().at(-1)).toContain(`cannot read ${FILE}`);
  });

  it('skips global schema files named off or show', async () => {
    const h = await started({
      files: { [`${GLOBAL_DIR}/off.json`]: OBJECT_SCHEMA, [`${GLOBAL_DIR}/show.json`]: OBJECT_SCHEMA },
    });
    const text = h.messages().at(-1) ?? '';

    expect(text).toContain(`${GLOBAL_DIR}/off.json (reserved name)`);
    expect(text).toContain(`${GLOBAL_DIR}/show.json (reserved name)`);

    await h.command('');

    expect(h.messages().at(-1)).not.toContain('  off (global)');
  });
});
