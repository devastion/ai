/* oxlint-disable eslint/func-style, eslint/require-await, unicorn/no-array-callback-reference, unicorn/no-useless-promise-resolve-reject, vitest/prefer-called-with -- test doubles and assertions favour readable cases over these style rules */
import { describe, expect, it, vi } from 'vitest';

import { createHeaderExtension } from '../src/index.ts';
import { createFakePi, deferred, depsOf, detectDeps } from './fake-pi.ts';

const ESC = '\u001B';
const strip = (text: string): string => text.replaceAll(new RegExp(`${ESC}\\[[0-9;]*m`, 'gu'), '');

type Reply = { stdout: string; code: number };

function setup(options: { sshReply?: unknown; exec?: () => Promise<Reply>; mode?: string } = {}) {
  const fake = createFakePi('sshReply' in options ? { sshReply: options.sshReply } : {});
  const deps = detectDeps({
    exec: options.exec ?? (async () => Promise.resolve({ stdout: '15.1', code: 0 })),
    env: { EDITOR: 'nvim' },
  });
  createHeaderExtension(fake.api, depsOf(deps));
  return { fake, ctx: fake.context(options.mode ?? 'tui') };
}

const settle = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

const text = (lines: readonly string[]): string => lines.map(strip).join('\n');

describe('header extension', () => {
  it('installs the header before any detector resolves', async () => {
    const pending = deferred<Reply>();
    const { fake, ctx } = setup({ exec: async () => pending.promise });
    await fake.fire('session_start', ctx);

    expect(fake.ui.header).toBeDefined();

    const { component } = fake.mount();
    const out = component.render(120);

    // Only the editor is synchronous, so the environment line shows it alone.
    expect(text(out)).toContain('NeoVim');
    expect(text(out)).not.toContain('macOS');

    pending.resolve({ stdout: '15.1', code: 0 });
    await settle();

    expect(text(component.render(120))).toContain('macOS 15.1');
  });

  it('fills in parts as detectors resolve and requests a re-render', async () => {
    const { fake, ctx } = setup();
    await fake.fire('session_start', ctx);
    const { component, renders } = fake.mount();
    await settle();

    expect(renders).toHaveBeenCalled();

    const out = text(component.render(120));

    expect(out).toContain('macOS 15.1');
    expect(out).toContain('NeoVim');
    expect(out).toContain('agent v1.7.0');
  });

  it('drops results from a previous generation', async () => {
    const calls: Array<ReturnType<typeof deferred<Reply>>> = [];
    const { fake, ctx } = setup({
      exec: async () => {
        const call = deferred<Reply>();
        calls.push(call);
        return call.promise;
      },
    });
    await fake.fire('session_start', ctx);
    const old = fake.mount();
    await fake.fire('session_start', ctx);
    const current = fake.mount();
    old.renders.mockClear();
    current.renders.mockClear();
    // Two generations ran sw_vers and pi-bolt: calls 0 and 1 belong to the first.
    for (const call of calls.slice(0, 2)) {
      call.resolve({ stdout: '9.9.9 (Pi-Bolt 9.9.9, jit)', code: 0 });
    }
    await settle();

    expect(text(old.component.render(120))).not.toContain('9.9.9');
    expect(text(current.component.render(120))).not.toContain('9.9.9');
    expect(old.renders).not.toHaveBeenCalled();
    expect(current.renders).not.toHaveBeenCalled();

    for (const call of calls.slice(2)) {
      call.resolve({ stdout: '8.8.8 (Pi-Bolt 8.8.8, jit)', code: 0 });
    }
    await settle();

    expect(text(current.component.render(120))).toContain('Pi-Bolt 8.8.8');
    expect(text(current.component.render(120))).not.toContain('Pi-Bolt 9.9.9');
    expect(current.renders).toHaveBeenCalled();
    expect(old.renders).not.toHaveBeenCalled();
  });

  it('does not repaint after shutdown when pending detection resolves', async () => {
    const pending = deferred<Reply>();
    const { fake, ctx } = setup({ exec: async () => pending.promise });
    await fake.fire('session_start', ctx);
    const { component, renders } = fake.mount();
    await settle();
    await fake.fire('session_shutdown', ctx);
    renders.mockClear();

    pending.resolve({ stdout: '15.1', code: 0 });
    await settle();

    expect(renders).not.toHaveBeenCalled();
    expect(text(component.render(120))).not.toContain('macOS 15.1');
  });

  it('unsubscribes from ssh events and clears the header on shutdown', async () => {
    const { fake, ctx } = setup();
    await fake.fire('session_start', ctx);

    expect(fake.listenerCount('ssh/status/v1')).toBe(1);

    await fake.fire('session_shutdown', ctx);

    expect(fake.listenerCount('ssh/status/v1')).toBe(0);
    expect(fake.ui.headerSets.at(-1)).toBeUndefined();
    expect(fake.ui.headerSets).toHaveLength(2);
  });

  it('does nothing outside the TUI', async () => {
    const { fake, ctx } = setup({ mode: 'print' });
    await fake.fire('session_start', ctx);
    await fake.fire('session_shutdown', ctx);
    await settle();

    expect(fake.ui.headerSets).toHaveLength(0);
    expect(fake.events.on).not.toHaveBeenCalled();
  });

  it('omits only the part whose detector throws', async () => {
    const { fake, ctx } = setup({ exec: async () => Promise.reject(new Error('boom')) });
    await fake.fire('session_start', ctx);
    const { component } = fake.mount();
    await settle();
    const out = text(component.render(120));

    expect(out).toContain('macOS');
    expect(out).toContain('NeoVim');
    expect(out).not.toContain('Pi-Bolt');
  });

  it('skips detection while ssh is active and runs it when it ends', async () => {
    const exec = vi.fn<() => Promise<Reply>>(async () => ({ stdout: '15.1', code: 0 }));
    const { fake, ctx } = setup({ sshReply: { active: { host: 'h', path: '/p' } }, exec });
    await fake.fire('session_start', ctx);
    const { component } = fake.mount();
    await settle();

    expect(text(component.render(120))).not.toContain('NeoVim');
    expect(exec).not.toHaveBeenCalled();

    fake.publish('ssh/status/v1', { active: null });
    fake.publish('ssh/status/v1', { active: null });
    await settle();

    expect(exec).toHaveBeenCalledTimes(2);
    expect(text(component.render(120))).toContain('NeoVim');

    fake.publish('ssh/status/v1', { active: { host: 'h' } });

    expect(text(component.render(120))).not.toContain('NeoVim');

    fake.publish('ssh/status/v1', { active: null });

    expect(exec).toHaveBeenCalledTimes(2);
    expect(text(component.render(120))).toContain('NeoVim');
  });

  it('starts detection at once when ssh does not answer, and hides on a later status', async () => {
    const { fake, ctx } = setup();
    await fake.fire('session_start', ctx);
    const { component } = fake.mount();
    await settle();

    expect(text(component.render(120))).toContain('NeoVim');

    fake.publish('ssh/status/v1', { active: { host: 'h' } });

    expect(text(component.render(120))).not.toContain('NeoVim');

    fake.publish('ssh/status/v1', 'garbage');

    expect(text(component.render(120))).not.toContain('NeoVim');
  });
});
