import { createFakePiCore } from '@devastion/pi-lib/testing';
/* oxlint-disable typescript/promise-function-async, typescript/strict-void-return -- test doubles record into mutable arrays and are partial fakes of pi's API */
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type Notification = { message: string; type: string | undefined };

export type FakeUi = {
  notifications: Notification[];
  statuses: Map<string, string | undefined>;
  confirms: Array<{ title: string; message: string }>;
  confirmAnswer: boolean;
};

export type FakeContext = {
  cwd: string;
  hasUI: boolean;
  sessionManager: { getBranch: () => unknown[] };
  ui: {
    notify: (message: string, type?: string) => void;
    setStatus: (key: string, text: string | undefined) => void;
    confirm: (title: string, message: string) => Promise<boolean>;
  };
};

export type RegisteredTool = {
  name: string;
  promptGuidelines?: string[];
  execute: (
    id: string,
    params: unknown,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: unknown,
  ) => Promise<{ content: Array<{ type: string; text?: string }> }>;
};

export type FakePi = {
  api: ExtensionAPI;
  entries: Array<{ type: string; data: unknown }>;
  tools: Map<string, RegisteredTool>;
  activeTools: string[];
  flags: Map<string, string | boolean>;
  published: unknown[];
  emit: (name: string, event: unknown, ctx: FakeContext) => Promise<unknown>;
  command: (name: string, args: string, ctx: FakeContext) => Promise<void>;
  completions: (name: string, prefix: string) => Promise<unknown>;
};

export function createFakeUi(): FakeUi {
  return { notifications: [], statuses: new Map(), confirms: [], confirmAnswer: true };
}

export function createContext(
  ui: FakeUi,
  options: { cwd?: string; hasUI?: boolean; branch?: unknown[] } = {},
): FakeContext {
  return {
    cwd: options.cwd ?? '/Users/me/proj',
    hasUI: options.hasUI ?? true,
    sessionManager: { getBranch: () => options.branch ?? [] },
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
    },
  };
}

export function savedEntry(target: string | null): unknown {
  return { type: 'custom', customType: 'ssh:target', data: { target } };
}

export function createFakePi(): FakePi {
  const core = createFakePiCore<RegisteredTool>();
  core.activeTools = ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'powershell', 'other'];
  const published: unknown[] = [];
  core.events.on('ssh/status/v1', (data) => published.push(data));
  return {
    api: core.api,
    entries: core.entries,
    tools: core.tools,
    flags: core.flags,
    published,
    // `activeTools` is replaced by `setActiveTools`, so read through the core.
    get activeTools(): string[] {
      return core.activeTools;
    },
    set activeTools(names: string[]) {
      core.activeTools = names;
    },
    emit: core.emit,
    command: core.command,
    completions: core.completions,
  };
}
