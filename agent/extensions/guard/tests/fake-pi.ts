import { createFakePiCore } from '@devastion/pi-lib/testing';
/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable arrays, return pre-resolved promises and are partial fakes of pi's API */
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type Notification = { message: string; type: string | undefined };

export type FakeUi = {
  notifications: Notification[];
  statuses: Map<string, string | undefined>;
  selectCalls: Array<{ title: string; options: string[]; opts: unknown }>;
  /** Answers each select call; the default answers "Deny". */
  answer: (title: string, options: string[]) => Promise<string | undefined>;
};

export type FakeContext = {
  cwd: string;
  hasUI: boolean;
  signal: AbortSignal | undefined;
  isProjectTrusted: () => boolean;
  ui: {
    select: (title: string, options: string[], opts?: unknown) => Promise<string | undefined>;
    notify: (message: string, type?: string) => void;
    setStatus: (key: string, text: string | undefined) => void;
  };
};

export type FakePi = {
  api: ExtensionAPI;
  entries: Array<{ type: string; data: unknown }>;
  emit: (name: string, event: unknown, ctx: FakeContext) => Promise<unknown>;
  command: (name: string, args: string, ctx: FakeContext) => Promise<void>;
};

export function createFakeUi(): FakeUi {
  return {
    notifications: [],
    statuses: new Map(),
    selectCalls: [],
    answer: () => Promise.resolve('Deny'),
  };
}

export function createContext(
  ui: FakeUi,
  options: { cwd?: string; hasUI?: boolean; trusted?: boolean } = {},
): FakeContext {
  return {
    cwd: options.cwd ?? '/repo',
    hasUI: options.hasUI ?? true,
    signal: undefined,
    isProjectTrusted: () => options.trusted ?? false,
    ui: {
      select: (title, choices, opts) => {
        ui.selectCalls.push({ title, options: choices, opts });
        return ui.answer(title, choices);
      },
      notify: (message, type) => {
        ui.notifications.push({ message, type });
      },
      setStatus: (key, text) => {
        ui.statuses.set(key, text);
      },
    },
  };
}

export function createFakePi(): FakePi {
  return createFakePiCore();
}
