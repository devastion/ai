/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable arrays and are partial fakes of pi's API */
import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type Notification = { message: string; type: string | undefined };

export type FakeUi = {
  notifications: Notification[];
  statuses: Map<string, string | undefined>;
  confirms: Array<{ title: string; message: string }>;
  confirmAnswer: boolean;
  selects: Array<{ title: string; options: string[] }>;
  /** Index of the option `select` returns; `undefined` cancels. */
  selectAnswer: number | undefined;
};

export type FakeContext = {
  cwd: string;
  hasUI: boolean;
  mode: 'tui' | 'rpc' | 'json' | 'print';
  isIdle: () => boolean;
  sessionManager: {
    getSessionId: () => string;
    getHeader: () => { parentSession?: string } | undefined;
    getLeafId: () => string | undefined;
    getEntries: () => unknown[];
    getBranch: () => unknown[];
  };
  ui: {
    notify: (message: string, type?: string) => void;
    setStatus: (key: string, text: string | undefined) => void;
    confirm: (title: string, message: string) => Promise<boolean>;
    select: (title: string, options: string[]) => Promise<string | undefined>;
  };
};

export type FakePi = {
  api: ExtensionAPI;
  entries: Array<{ type: string; data: unknown }>;
  messages: Array<{ customType: string; content: string }>;
  emit: (name: string, event: unknown, ctx: FakeContext) => Promise<unknown>;
  command: (name: string, args: string, ctx: FakeContext) => Promise<void>;
  publish: (channel: string, payload: unknown) => void;
};

export type ContextOptions = {
  cwd: string;
  sessionId?: string;
  parentSession?: string;
  hasUI?: boolean;
  mode?: FakeContext['mode'];
  idle?: boolean;
  branch?: unknown[];
};

export function createFakeUi(): FakeUi {
  return {
    notifications: [],
    statuses: new Map(),
    confirms: [],
    confirmAnswer: true,
    selects: [],
    selectAnswer: 0,
  };
}

/** Session entries as pi stores them, built from what the extension appended. */
function asSessionEntries(pi: FakePi): unknown[] {
  return pi.entries.map((entry, index) => ({
    type: 'custom',
    customType: entry.type,
    id: `e${String(index)}`,
    data: entry.data,
  }));
}

export function createContext(pi: FakePi, ui: FakeUi, options: ContextOptions): FakeContext {
  return {
    cwd: options.cwd,
    hasUI: options.hasUI ?? true,
    mode: options.mode ?? 'tui',
    isIdle: () => options.idle ?? true,
    sessionManager: {
      getSessionId: () => options.sessionId ?? 'session-a',
      getHeader: () => (options.parentSession === undefined ? undefined : { parentSession: options.parentSession }),
      getLeafId: () => `leaf-${String(pi.entries.length)}`,
      getEntries: () => asSessionEntries(pi),
      getBranch: () => options.branch ?? asSessionEntries(pi),
    },
    ui: {
      notify: (message, type) => {
        ui.notifications.push({ message, type });
      },
      setStatus: (key, text) => {
        ui.statuses.set(key, text);
      },
      confirm: (title, message) => {
        ui.confirms.push({ title, message });
        return Promise.resolve(ui.confirmAnswer);
      },
      select: (title, choices) => {
        ui.selects.push({ title, options: choices });
        return Promise.resolve(ui.selectAnswer === undefined ? undefined : choices[ui.selectAnswer]);
      },
    },
  };
}

export function createFakePi(): FakePi {
  const messages: FakePi['messages'] = [];
  const core = createFakePiCore({
    api: {
      sendMessage: (message: { customType: string; content: string }) => {
        messages.push({ customType: message.customType, content: message.content });
      },
    },
  });
  return {
    api: core.api,
    entries: core.entries,
    messages,
    emit: core.emit,
    command: core.command,
    publish: (channel, payload) => {
      core.events.emit(channel, payload);
    },
  };
}
