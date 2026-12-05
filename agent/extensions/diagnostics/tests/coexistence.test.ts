import { SSH_STATUS_EVENT } from '@devastion/pi-lib';
import type { Handler } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { createVerifyGate } from '../../verify-gate/src/index.ts';
import { createHarness as createGateHarness } from '../../verify-gate/tests/fake-pi.ts';
import { createDiagnostics } from '../src/index.ts';
import { createHarness, ok } from './fake-pi.ts';

const error = 'src/a.ts(12,5): error TS2322: Type mismatch.';

describe.each(['diagnostics-first', 'gate-first'] as const)('coexistence: %s', (order) => {
  it('keeps feedback, settle checks, commands and SSH suppression independent', async () => {
    const h = createHarness({
      respond: (call) => {
        if (call.command === 'git') {
          return ok('', 128);
        }
        return ok(call.command.endsWith('/tsc') ? error : '');
      },
    });
    const gate = createGateHarness();
    const handlers: Handler[] = [];
    const api = new Proxy(h.core.api, {
      get(target, property, receiver): unknown {
        if (property === 'on') {
          return (name: string, handler: Handler) => {
            if (name === 'tool_result') {
              handlers.push(handler);
              return () => {
                const index = handlers.indexOf(handler);
                if (index !== -1) {
                  handlers.splice(index, 1);
                }
              };
            }
            return (target.on as (event: string, callback: Handler) => unknown)(name, handler);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });
    function diagnostics(): void {
      createDiagnostics(api, h.deps);
    }
    function verify(): void {
      createVerifyGate(api, gate.deps);
    }
    if (order === 'diagnostics-first') {
      diagnostics();
      verify();
    } else {
      verify();
      diagnostics();
    }
    const ctx = { ...h.ctx(), sessionManager: { getSessionId: () => 'sess' } };
    await h.core.emit('session_start', { type: 'session_start' }, ctx);
    async function prompt(): Promise<void> {
      await h.core.emit('before_agent_start', { type: 'before_agent_start' }, ctx);
      await h.core.emit('agent_start', { type: 'agent_start' }, ctx);
    }
    async function edit(): Promise<{ content: Array<{ type: string; text: string }>; isError: boolean }> {
      const event: {
        type: string;
        toolName: string;
        toolCallId: string;
        input: { path: string };
        content: Array<{ type: string; text: string }>;
        isError: boolean;
        details?: unknown;
        structuredContent?: unknown;
        usage?: unknown;
      } = {
        type: 'tool_result',
        toolName: 'edit',
        toolCallId: 'call',
        input: { path: '/repo/src/a.ts' },
        content: [{ type: 'text', text: 'edited' }],
        isError: false,
      };
      function applyPatch(patch: Partial<typeof event> | undefined): void {
        if (patch === undefined) {
          return;
        }
        if (patch.content !== undefined) {
          event.content = patch.content;
          if (patch.structuredContent === undefined) {
            delete event.structuredContent;
          }
        }
        if (patch.details !== undefined) {
          event.details = patch.details;
        }
        if (patch.structuredContent !== undefined) {
          event.structuredContent = patch.structuredContent;
        }
        if (patch.isError !== undefined) {
          event.isError = patch.isError;
        }
        if (patch.usage !== undefined) {
          event.usage = patch.usage;
        }
      }
      const pending = (async () => {
        for (const handler of handlers) {
          const patch = (await handler(event, ctx)) as Partial<typeof event> | undefined;
          applyPatch(patch);
        }
        return event;
      })();
      const [result] = await Promise.all([pending, h.clock.advance(200)]);
      return result;
    }
    async function boundary(): Promise<void> {
      const reply = await h.core.emit(
        'agent_before_settle',
        {
          type: 'agent_before_settle',
          entries: [],
          continue: false,
          context: {},
          outcome: 'completed',
        },
        ctx,
      );

      expect(reply).toBeUndefined();

      await h.core.emit('agent_settled', { type: 'agent_settled', aborted: false }, ctx);
    }
    function commands(): string[] {
      return h.calls.filter((call) => call.command !== 'git').map((call) => call.command);
    }
    function npmArgs(): string[][] {
      return h.calls.filter((call) => call.command === '/usr/bin/npm').map((call) => call.args);
    }
    const expectedChecks = [
      ['run', '-s', 'typecheck'],
      ['run', '-s', 'lint'],
      ['run', '-s', 'test'],
    ];

    await prompt();
    const firstEdit = await edit();

    expect(firstEdit.content[0]).toStrictEqual({ type: 'text', text: 'edited' });
    expect(firstEdit.isError).toStrictEqual(false);
    expect(firstEdit.content.map((item) => item.text).join('\n')).toContain('src/a.ts:12:5 error TS2322');
    expect(commands()).toStrictEqual(['/repo/node_modules/.bin/tsc']);

    await expect(boundary()).resolves.toBeUndefined();

    expect(npmArgs()).toStrictEqual(expectedChecks);
    expect(commands()).toStrictEqual(['/repo/node_modules/.bin/tsc', '/usr/bin/npm', '/usr/bin/npm', '/usr/bin/npm']);
    expect(h.statuses.get('verify-gate')).toBe('✓ checks');

    await h.core.command('diagnostics', 'off', ctx);
    h.calls.length = 0;
    await prompt();
    const disabledEdit = await edit();

    expect(disabledEdit.content).toStrictEqual([{ type: 'text', text: 'edited' }]);
    expect(disabledEdit.isError).toStrictEqual(false);
    expect(commands()).toStrictEqual([]);

    await boundary();

    expect(commands()).toStrictEqual(['/usr/bin/npm', '/usr/bin/npm', '/usr/bin/npm']);
    expect(npmArgs()).toStrictEqual(expectedChecks);
    expect(h.statuses.get('diagnostics')).toBe('diag off');

    await h.core.command('diagnostics', 'on', ctx);
    await h.core.command('verify-gate', 'off', ctx);
    h.calls.length = 0;
    await prompt();
    const secondEdit = await edit();

    expect(secondEdit.content.map((item) => item.text).join('\n')).toContain('src/a.ts:12:5 error TS2322');

    await boundary();

    expect(commands()).toStrictEqual(['/repo/node_modules/.bin/tsc']);
    expect(npmArgs()).toStrictEqual([]);
    expect(h.statuses.get('verify-gate')).toBe('checks off');

    await h.core.command('verify-gate', 'on', ctx);
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/srv' } });

    expect(h.statuses.get('diagnostics')).toBe('diag off (ssh)');
    expect(h.statuses.get('verify-gate')).toBe('checks off (ssh)');

    h.calls.length = 0;
    await prompt();
    const sshEdit = await edit();

    expect(sshEdit.content).toStrictEqual([{ type: 'text', text: 'edited' }]);
    expect(sshEdit.isError).toStrictEqual(false);

    await boundary();

    expect(h.calls).toStrictEqual([]);

    h.core.events.emit(SSH_STATUS_EVENT, { active: null });
    await prompt();
    const resumedEdit = await edit();

    expect(resumedEdit.content.map((item) => item.text).join('\n')).toContain('src/a.ts:12:5 error TS2322');

    await boundary();

    expect(commands()).toStrictEqual(['/repo/node_modules/.bin/tsc', '/usr/bin/npm', '/usr/bin/npm', '/usr/bin/npm']);
    expect(npmArgs()).toStrictEqual(expectedChecks);

    await h.core.emit('session_shutdown', { type: 'session_shutdown' }, ctx);
    const statusesAfterShutdown = [...h.statuses.entries()];
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/srv' } });

    expect([...h.statuses.entries()]).toStrictEqual(statusesAfterShutdown);
  });
});
