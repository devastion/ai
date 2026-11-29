/* oxlint-disable import/no-namespace, typescript/consistent-type-imports, typescript/explicit-function-return-type, vitest/prefer-import-in-mock, vitest/require-mock-type-parameters -- activation cases read best as flat tests; the mock wraps one module function */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createVimMode } from '../src/index.ts';
import * as internals from '../src/internals.ts';
import { createFakeCtx, createFakePi } from './fake-pi.ts';

vi.mock('../src/internals.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/internals.ts')>();
  return { ...original, checkInternals: vi.fn(original.checkInternals) };
});

function setup(mode = 'tui') {
  const pi = createFakePi();
  createVimMode(pi.api);
  return { pi, fake: createFakeCtx(mode) };
}

describe('vim-mode activation', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, Symbol.for('pi.vim-mode.wanted'));
  });

  it('installs the editor on session_start in TUI mode (case 48)', async () => {
    const { pi, fake } = setup();
    await pi.emit('session_start', {}, fake.ctx);
    expect(fake.current()).toBeDefined();
    const editor = fake.build() as { currentMode: string };
    expect(editor.currentMode).toBe('insert');
  });

  it('installs nothing outside TUI mode (case 49)', async () => {
    const { pi, fake } = setup('rpc');
    await pi.emit('session_start', {}, fake.ctx);
    expect(fake.factories).toHaveLength(0);
  });

  it('stays off after /vim and a new session (case 50)', async () => {
    const { pi, fake } = setup();
    await pi.emit('session_start', {}, fake.ctx);
    await pi.command('vim', '', fake.ctx);
    expect(fake.current()).toBeUndefined();
    expect(fake.notifications.at(-1)?.message).toBe('Vi mode off');
    const before = fake.factories.length;
    await pi.emit('session_start', {}, fake.ctx);
    expect(fake.factories).toHaveLength(before);
  });

  it('stays off after /reload (case 51)', async () => {
    const first = setup();
    await first.pi.emit('session_start', {}, first.fake.ctx);
    await first.pi.command('vim', '', first.fake.ctx);
    const second = setup();
    await second.pi.emit('session_start', {}, second.fake.ctx);
    expect(second.fake.factories).toHaveLength(0);
  });

  it('turns back on with /vim', async () => {
    const { pi, fake } = setup();
    await pi.command('vim', '', fake.ctx);
    expect(fake.current()).toBeUndefined();
    await pi.command('vim', '', fake.ctx);
    expect(fake.current()).toBeDefined();
    expect(fake.notifications.at(-1)?.message).toBe('Vi mode on (Esc for Normal mode)');
  });

  it('falls back to the plain editor when internals are missing (case 52)', async () => {
    const { pi, fake } = setup();
    vi.mocked(internals.checkInternals).mockReturnValueOnce({ ok: false, missing: ['scrollOffset'] });
    await pi.emit('session_start', {}, fake.ctx);
    const editor = fake.build() as { currentMode?: string };
    expect(editor.currentMode).toBeUndefined();
    expect(fake.notifications.at(-1)).toStrictEqual({
      message: 'vim-mode: pi-tui changed (scrollOffset); vi mode off',
      type: 'warning',
    });
    await pi.emit('session_start', {}, fake.ctx);
    expect(fake.factories).toHaveLength(1);
  });

  it('removes the editor after a key failure (case 53)', async () => {
    const { pi, fake } = setup();
    await pi.emit('session_start', {}, fake.ctx);
    const editor = fake.build() as { getText: () => string; handleInput: (d: string) => void };
    vi.spyOn(editor, 'getText').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    editor.handleInput('a');
    await Promise.resolve();
    expect(fake.current()).toBeUndefined();
    expect(fake.notifications.at(-1)?.message).toBe('vim-mode: editor failed (boom); vi mode off. /vim to retry');
  });

  it('removes and disposes the editor on session_shutdown (case 55)', async () => {
    const { pi, fake } = setup();
    await pi.emit('session_start', {}, fake.ctx);
    fake.build();
    await pi.emit('session_shutdown', {}, fake.ctx);
    expect(fake.current()).toBeUndefined();
    expect(fake.writes.at(-1)).toBe('\u001B[0 q');
  });
});
