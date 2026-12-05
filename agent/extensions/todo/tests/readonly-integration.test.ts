import { deferred } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { createHarness, PLAN } from '../../readonly/tests/fake-pi.ts';
import { createTodo } from '../src/index.ts';

describe('readonly and todo handshake', () => {
  it('settles an unanswered todo selection on submit abort without seeding', async () => {
    const h = await createHarness();
    createTodo(h.core.api);
    const ctx = h.ctx();
    Object.assign(ctx.ui, {
      setWidget: () => {
        /* UI boundary */
      },
    });
    const started = deferred<boolean>();
    ctx.ui.select = async (title, _options, opts) => {
      if (title.startsWith('Plan:')) {
        return 'Execute';
      }
      started.resolve(true);
      const { signal } = opts as { signal: AbortSignal };
      await new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
        } else {
          signal.addEventListener(
            'abort',
            () => {
              resolve();
            },
            { once: true },
          );
        }
      });
      // oxlint-disable-next-line unicorn/no-useless-undefined -- select resolves with no choice
      return undefined;
    };
    await h.core.emit('session_start', {}, ctx);
    await h.core.command('todos', 'add existing', ctx);
    await h.core.command('readonly', 'on', ctx);
    const controller = new AbortController();
    const result = h.core.tools.get('submit_plan')!.execute('1', PLAN, controller.signal, undefined, ctx);
    await started.promise;
    controller.abort();
    const outcome = await result;

    expect(outcome.content[0]?.text).not.toContain('The plan steps are in the todo list.');
    expect(h.core.entries.filter((entry) => entry.type === 'todo:state')).toHaveLength(1);
  });
});
