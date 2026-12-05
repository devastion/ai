import { describe, expect, it } from 'vitest';

import { createStructuredOutput } from '../src/index.ts';
import { createHarness, GLOBAL_DIR, OBJECT_SCHEMA, started } from './fake-pi.ts';
import type { Harness } from './fake-pi.ts';

const OUT = '/repo/out.json';

function active(h: Harness): 'on' | 'off' {
  return h.core.activeTools.includes('structured_output') ? 'on' : 'off';
}

function branchEntry(name?: string): unknown {
  return { type: 'custom', customType: 'structured-output:schema', data: { name } };
}

async function withSummary(options: Parameters<typeof started>[0] = {}): Promise<Harness> {
  const h = await started({ ...options, flags: { schema: 'summary', ...options.flags } });
  await h.prompt();
  return h;
}

describe('structured-output session and settle', () => {
  it('writes the unresolved --schema to the out file and stderr without UI', async () => {
    const h = await started({
      flags: { schema: 'missing.json', 'structured-out': 'out.json' },
      hasUI: false,
    });

    expect(h.written(OUT)).toStrictEqual({
      ok: false,
      schema: 'missing.json',
      error: 'structured-output: --schema: cannot read /repo/missing.json',
    });
    expect(h.stderr).toStrictEqual(['structured-output: --schema: cannot read /repo/missing.json\n']);
  });

  it('writes the skipped-files warning and a failed output write to stderr without UI', async () => {
    const h = createHarness({
      files: { [`${GLOBAL_DIR}/bad.json`]: '{' },
      hasUI: false,
      flags: { schema: 'summary', 'structured-out': 'out.json' },
    });
    createStructuredOutput(h.core.api, {
      ...h.deps,
      writeOutput: () => {
        throw new Error('disk full');
      },
    });
    await h.start();

    expect(h.stderr.at(-1)).toContain('skipped schema files');

    await h.prompt();
    await h.beforeSettle();
    await h.settled();

    expect(h.stderr.join('')).toContain('cannot write /repo/out.json: disk full');
  });

  it('does not remind or publish for a custom run before the first user prompt', async () => {
    const h = await started({ flags: { schema: 'summary', 'structured-out': 'out.json' } });
    await h.core.emit('before_agent_start', { messageType: 'custom' }, h.ctx());

    await expect(h.beforeSettle()).resolves.toBeUndefined();

    await h.settled();

    expect(h.writes.size).toBe(0);
    expect(h.notifications.filter((n) => n.type === 'error')).toStrictEqual([]);
  });

  it('does not remind when the run ended in error', async () => {
    const h = await withSummary();

    await expect(h.beforeSettle('error')).resolves.toBeUndefined();
  });

  it('gives each user run a fresh reminder and attempt count', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });
    await h.end(true);

    await expect(h.beforeSettle()).resolves.toMatchObject({ continue: true });

    await h.settled();

    expect(h.written(OUT)).toMatchObject({ error: 'structured_output was not called (1 rejected call)' });

    await h.prompt();

    await expect(h.beforeSettle()).resolves.toMatchObject({ continue: true });

    await h.settled();

    expect(h.written(OUT)).toMatchObject({ error: 'structured_output was not called' });
  });

  it('keeps a path-selected schema on reload even when a built-in has its name', async () => {
    const path = '/repo/schemas/summary.json';
    const h = await started({
      files: { [path]: OBJECT_SCHEMA },
      branch: [{ type: 'custom', customType: 'structured-output:schema', data: { name: 'summary', path } }],
    });
    await h.start('reload');

    expect(active(h)).toBe('on');
    expect(h.tool()?.parameters).toMatchObject({ required: ['verdict'] });

    await h.start('reload');

    expect(h.tool()?.parameters).toMatchObject({ required: ['verdict'] });
  });

  it('does not append an entry when --schema repeats the branch selection', async () => {
    const h = await started({
      flags: { schema: 'summary' },
      branch: [branchEntry('summary')],
    });

    expect(h.core.entries).toStrictEqual([]);
    expect(active(h)).toBe('on');
  });
});
