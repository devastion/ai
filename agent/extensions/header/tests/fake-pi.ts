import { createFakePiCore } from '@devastion/pi-lib/testing';
/* oxlint-disable eslint/func-style, typescript/explicit-module-boundary-types, typescript/strict-void-return, vitest/require-mock-type-parameters -- test doubles are partial, mutable fakes of pi's API */
import type { EventBus, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { vi } from 'vitest';

import type { ColorMode, ThemeLike } from '../src/colors.ts';
import type { Deps } from '../src/controller.ts';
import type { DetectDeps } from '../src/detect/deps.ts';

type Listener = (data: unknown) => void;
type HeaderFactory = (
  tui: { requestRender: () => void },
  theme: ThemeLike,
) => { render: (width: number) => readonly string[]; dispose?: () => void };

const ESC = '\u001B';
const TOKEN_ANSI: Readonly<Record<string, string>> = {
  accent: `${ESC}[38;2;255;0;0m`,
  syntaxKeyword: `${ESC}[38;2;0;0;255m`,
  dim: `${ESC}[38;2;100;100;100m`,
  warning: `${ESC}[38;2;255;200;0m`,
  syntaxFunction: `${ESC}[38;2;0;255;0m`,
  syntaxString: `${ESC}[38;2;0;255;255m`,
};

/** A theme that paints with real escapes so `visibleWidth` sees the same text as in pi. */
export function fakeTheme(overrides: Readonly<Record<string, string>> = {}, mode: ColorMode = 'truecolor'): ThemeLike {
  const ansi = (token: string): string => overrides[token] ?? TOKEN_ANSI[token] ?? `${ESC}[39m`;
  return {
    fg: (color, text) => `${ansi(color)}${text}${ESC}[39m`,
    bold: (text) => `${ESC}[1m${text}${ESC}[22m`,
    getFgAnsi: ansi,
    getColorMode: () => mode,
  };
}

export type FakeUi = {
  header: HeaderFactory | undefined;
  headerSets: Array<HeaderFactory | undefined>;
};

export function createFakePi(options: { sshReply?: unknown } = {}) {
  const listeners = new Map<string, Set<Listener>>();
  const ui: FakeUi = { header: undefined, headerSets: [] };
  let mounted: ReturnType<HeaderFactory> | undefined;
  const emit = (channel: string, data: unknown): void => {
    for (const listener of listeners.get(channel) ?? []) {
      listener(data);
    }
  };
  const events = {
    emit: vi.fn((channel: string, data: unknown) => {
      emit(channel, data);
      if (channel === 'ssh/status/request/v1' && 'sshReply' in options) {
        emit('ssh/status/v1', options.sshReply);
      }
    }),
    on: vi.fn((channel: string, listener: Listener) => {
      const set = listeners.get(channel) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(channel, set);
      return () => {
        set.delete(listener);
      };
    }),
  };
  const core = createFakePiCore({
    // The header tests spy on `on` and count listeners, which pi's real bus does not offer.
    events: events as unknown as EventBus,
  });
  const { api } = core;

  const context = (mode = 'tui'): ExtensionContext =>
    ({
      mode,
      ui: {
        setHeader: (factory: HeaderFactory | undefined) => {
          mounted?.dispose?.();
          mounted = undefined;
          ui.header = factory;
          ui.headerSets.push(factory);
        },
      },
    }) as unknown as ExtensionContext;

  return {
    api,
    ui,
    events,
    context,
    /** Publishes on an event channel as another extension would. */
    publish: emit,
    listenerCount: (channel: string): number => listeners.get(channel)?.size ?? 0,
    fire: async (name: string, ctx: ExtensionContext): Promise<void> => {
      await core.emit(name, { reason: 'startup' }, ctx);
    },
    mount: (theme: ThemeLike = fakeTheme()) => {
      if (ui.header === undefined) {
        throw new Error('no header was set');
      }
      mounted?.dispose?.();
      const renders = vi.fn();
      const component = ui.header({ requestRender: renders }, theme);
      mounted = component;
      return { component, renders };
    },
  };
}

export { deferred } from '@devastion/pi-lib/testing';

export function detectDeps(overrides: Partial<DetectDeps> = {}): DetectDeps {
  return {
    exec: () => Promise.resolve({ stdout: '', code: 1 }),
    readFile: () => Promise.reject(new Error('ENOENT')),
    platform: 'darwin',
    env: {},
    osInfo: { type: 'Plan9', release: '4' },
    ...overrides,
  };
}

export function depsOf(detect: DetectDeps, version: string | undefined = '1.7.0'): Deps {
  return { version, detectDeps: () => detect };
}
