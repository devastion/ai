/* oxlint-disable unicorn/no-null -- the entry wire format for off is `{ name: null }` */
import { METRICS_EVENT, STRUCTURED_OUTPUT_RESULT_EVENT } from '@devastion/pi-lib';
import { describe, expect, it } from 'vitest';

import { CWD, GLOBAL_DIR, OBJECT_SCHEMA, started, VALID_SUMMARY } from './fake-pi.ts';
import type { Harness } from './fake-pi.ts';

const REMINDER = "You haven't called structured_output. Call it now with the final result.";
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

describe('structured-output scenarios', () => {
  it('1: registers the flags and an inactive tool at load, with no schema selected', async () => {
    const h = await started();
    expect(h.flagNames).toStrictEqual(['schema', 'structured-out']);
    expect(h.registrations).toHaveLength(1);
    expect({ inactive: h.tool()?.defaultActive === false }).toStrictEqual({ inactive: true });
    expect(active(h)).toBe('off');
  });

  it('2: loads global schemas, and a trusted project replaces the global one of the same name', async () => {
    const files = {
      [`${GLOBAL_DIR}/verdict.json`]: OBJECT_SCHEMA,
      [`${GLOBAL_DIR}/only-global.json`]: OBJECT_SCHEMA,
      [`${CWD}/.pi/schemas/verdict.json`]: JSON.stringify({ type: 'object', properties: {} }),
    };
    const trusted = await started({ files });
    await trusted.command('');
    const listing = trusted.messages().at(-1) ?? '';
    expect(listing).toContain('summary (built-in)');
    expect(listing).toContain('only-global (global)');
    expect(listing).toContain('verdict (project)');
    const untrusted = await started({ files, trusted: false });
    await untrusted.command('');
    expect(untrusted.messages().at(-1)).toContain('verdict (global)');
  });

  it('3: skips invalid files with one warning that names them', async () => {
    const files = {
      [`${GLOBAL_DIR}/bad-json.json`]: '{',
      [`${GLOBAL_DIR}/array.json`]: JSON.stringify({ type: 'array' }),
      [`${GLOBAL_DIR}/big.json`]: OBJECT_SCHEMA,
      [`${GLOBAL_DIR}/bad-props.json`]: JSON.stringify({ type: 'object', properties: 5 }),
      [`${GLOBAL_DIR}/ref.json`]: JSON.stringify({
        type: 'object',
        properties: { a: { $ref: 'https://example.com/a.json' } },
      }),
      [`${GLOBAL_DIR}/good.json`]: OBJECT_SCHEMA,
    };
    const h = await started({ files, sizes: { [`${GLOBAL_DIR}/big.json`]: 70_000 } });
    const warnings = h.notifications.filter((n) => n.type === 'warning');
    expect(warnings).toHaveLength(1);
    const text = warnings[0]?.message ?? '';
    for (const name of ['bad-json', 'array', 'big', 'bad-props', 'ref']) {
      expect(text).toContain(`${GLOBAL_DIR}/${name}.json`);
    }
    expect(text).not.toContain('good.json');
  });

  it('4: a call that fails the defensive check is an error without terminate; three errors take the tool away', async () => {
    const h = await withSummary();
    const reply = await h.call({ headline: 1 });
    expect({ isError: reply['isError'] }).toStrictEqual({ isError: true });
    expect(reply['terminate']).toBeUndefined();
    expect(JSON.stringify(reply['content'])).toContain('/headline');
    await h.end(true);
    await h.end(true);
    expect(active(h)).toBe('on');
    await h.end(true);
    expect(active(h)).toBe('off');
    await h.end(true, 'other_tool');
  });

  it('5: a valid result is pretty JSON with details and terminate', async () => {
    const h = await withSummary();
    const reply = await h.call(VALID_SUMMARY);
    expect({ terminate: reply['terminate'] }).toStrictEqual({ terminate: true });
    expect(reply['details']).toStrictEqual({ schema: 'summary', value: VALID_SUMMARY });
    expect(reply['content']).toStrictEqual([{ type: 'text', text: JSON.stringify(VALID_SUMMARY, undefined, 2) }]);
  });

  it('6: the tool is not active while no schema is selected, and /schema off removes it', async () => {
    const h = await started();
    expect(active(h)).toBe('off');
    await h.command('summary');
    expect(active(h)).toBe('on');
    await h.command('off');
    expect(active(h)).toBe('off');
    expect(h.core.entries.at(-1)?.data).toHaveProperty('name', null);
  });

  it('7: the tool description, guidelines and parameters come from the schema', async () => {
    const h = await started({ files: { [`${GLOBAL_DIR}/verdict.json`]: OBJECT_SCHEMA } });
    await h.command('verdict');
    const tool = h.tool();
    expect(tool?.description).toBe(
      'Return the final result in the required structure. Call this exactly once, as your last action, when the task is complete. A verdict.',
    );
    expect(tool?.promptGuidelines).toHaveLength(3);
    expect(tool?.parameters).toMatchObject({ type: 'object', required: ['verdict'] });
    expect(h.core.entries).toStrictEqual([{ type: 'structured-output:schema', data: { name: 'verdict' } }]);
  });

  it('8: --schema selects by path relative to cwd and --structured-out writes the result', async () => {
    const h = await started({
      files: { [`${CWD}/schemas/x.json`]: OBJECT_SCHEMA },
      flags: { schema: 'schemas/x.json', 'structured-out': 'nested/out.json' },
    });
    await h.prompt();
    await h.call({ verdict: 'ok' });
    await h.settled();
    expect(h.written('/repo/nested/out.json')).toStrictEqual({
      ok: true,
      schema: 'x',
      value: { verdict: 'ok' },
    });
    expect(h.core.entries.at(-1)?.data).toStrictEqual({ name: 'x', path: '/repo/schemas/x.json' });
  });

  it('9: a missing call gets one reminder, then fails with a file, a notice and stderr without UI', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' }, hasUI: false });
    const first = await h.beforeSettle();
    expect(first).toMatchObject({ continue: true });
    expect(first?.entries?.at(-1)).toMatchObject({
      type: 'custom_message',
      customType: 'structured-output',
      content: REMINDER,
    });
    await expect(h.beforeSettle()).resolves.toBeUndefined();
    await h.settled();
    expect(h.written(OUT)).toStrictEqual({
      ok: false,
      schema: 'summary',
      error: 'structured_output was not called',
    });
    expect(h.messages()).toContain('structured_output was not called');
    expect(h.stderr).toStrictEqual(['structured_output was not called\n']);
  });

  it('10: rebuilds the selection from the branch on session_start and session_tree', async () => {
    const h = await started({ branch: [branchEntry('summary')] });
    expect(active(h)).toBe('on');
    h.core.entries.push({ type: 'structured-output:schema', data: { name: undefined } });
    await h.tree();
    expect(active(h)).toBe('off');
    await h.start('resume');
    expect(active(h)).toBe('off');
  });

  it('11: /schema selects, shows, completes and rejects unknown names', async () => {
    const h = await started({ files: { [`${GLOBAL_DIR}/verdict.json`]: OBJECT_SCHEMA } });
    await h.command('summary');
    await h.command('');
    expect(h.messages().at(-1)).toContain('Selected: summary');
    await h.command('show');
    expect(h.messages().at(-1)).toContain('"headline"');
    await h.command('show verdict');
    expect(h.messages().at(-1)).toContain('"verdict"');
    await h.command('nope');
    expect(h.notifications.at(-1)).toMatchObject({ type: 'error' });
    const values = (await h.core.completions('schema', '')) as Array<{ value: string }>;
    expect(values.map((item) => item.value)).toStrictEqual(['off', 'show', 'summary', 'verdict']);
    const shown = (await h.core.completions('schema', 'show v')) as Array<{ value: string }>;
    expect(shown.map((item) => item.value)).toStrictEqual(['show verdict']);
  });

  it('12: publishes the event and the metric when the run settles', async () => {
    const h = await withSummary();
    const seen: unknown[] = [];
    h.core.events.on(STRUCTURED_OUTPUT_RESULT_EVENT, (payload) => {
      seen.push(payload);
    });
    h.core.events.on(METRICS_EVENT, (payload) => {
      seen.push(payload);
    });
    await h.call(VALID_SUMMARY);
    await h.settled();
    expect(seen).toStrictEqual([
      { ok: true, schema: 'summary', value: VALID_SUMMARY },
      {
        ext: 'structured-output',
        name: 'result',
        data: { schema: 'summary', ok: true, attempts: 1 },
      },
    ]);
  });
});

describe('structured-output edge cases', () => {
  it('keeps the first valid result when a later call arrives', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });
    await h.call(VALID_SUMMARY);
    const second = await h.call({ ...VALID_SUMMARY, headline: 'other' }, 'c2');
    expect({ terminate: second['terminate'] }).toStrictEqual({ terminate: true });
    expect(JSON.stringify(second['content'])).toContain('already recorded');
    await h.settled();
    expect(h.written(OUT)).toMatchObject({ ok: true, value: { headline: 'h' } });
  });

  it('writes an aborted outcome and sends no reminder', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });
    await expect(h.beforeSettle('aborted')).resolves.toBeUndefined();
    await h.settled(true);
    expect(h.written(OUT)).toStrictEqual({ ok: false, schema: 'summary', error: 'aborted' });
    expect(h.notifications.filter((n) => n.type === 'error')).toStrictEqual([]);
  });

  it('applies --schema on startup only and otherwise follows the branch', async () => {
    const resumed = await started({ flags: { schema: 'summary' }, branch: [branchEntry()] });
    expect(active(resumed)).toBe('on');
    await resumed.core.command('schema', 'off', resumed.ctx());
    await resumed.start('resume');
    expect(active(resumed)).toBe('off');
    const noFlag = await started({ branch: [branchEntry('summary')] });
    expect(active(noFlag)).toBe('on');
  });

  it('warns and stays off when the branch names a schema that no longer exists', async () => {
    const h = await started({ branch: [branchEntry('gone')] });
    expect(active(h)).toBe('off');
    expect(h.messages().at(-1)).toContain('gone');
  });

  it('re-registers the tool inactive; only setActiveTools activates it', async () => {
    const h = await started();
    await h.command('summary');
    expect(h.registrations.length).toBeGreaterThan(1);
    expect(h.registrations.map((tool) => tool.defaultActive)).toStrictEqual(h.registrations.map(() => false));
    expect(h.core.activeTools).toStrictEqual(['structured_output']);
  });

  it('fails after three rejected calls without a reminder', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });
    for (let i = 0; i < 3; i += 1) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each failure follows the previous one
      await h.end(true);
    }
    await expect(h.beforeSettle()).resolves.toBeUndefined();
    await h.settled();
    expect(h.written(OUT)).toStrictEqual({
      ok: false,
      schema: 'summary',
      error: 'structured_output was not called (3 rejected calls)',
    });
  });

  it('starts a new run only for user messages and re-activates the tool', async () => {
    const h = await withSummary();
    await h.end(true);
    await h.end(true);
    await h.end(true);
    expect(active(h)).toBe('off');
    await h.core.emit('before_agent_start', { messageType: 'custom' }, h.ctx());
    expect(active(h)).toBe('off');
    await h.prompt();
    expect(active(h)).toBe('on');
  });

  it('does nothing at settle when no schema was selected', async () => {
    const h = await started({ flags: { 'structured-out': 'out.json' } });
    await h.prompt();
    await expect(h.beforeSettle()).resolves.toBeUndefined();
    await h.settled();
    expect(h.writes.size).toBe(0);
  });

  it('reports a failed --schema and writes nothing for a missing file', async () => {
    const h = await started({ flags: { schema: 'missing.json' } });
    expect(h.notifications.at(-1)).toMatchObject({ type: 'error' });
    expect(active(h)).toBe('off');
    expect([...h.writes.keys()]).toStrictEqual([]);
  });
});
