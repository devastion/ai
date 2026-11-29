/* oxlint-disable require-await, unicorn/no-null -- test double mirroring pi's mutable, callback-heavy platform types */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { FakePiCore, UiRecord } from '@devastion/pi-lib/testing';
import type { ExtensionCommandContext, SessionEntry } from '@earendil-works/pi-coding-agent';

export type NewSessionOptions = {
  parentSession?: string;
  setup?: (manager: FakeManager) => Promise<void>;
  withSession?: (ctx: FakeNext) => Promise<void>;
};

export type FakeManager = {
  entries: Array<{ type: string; data: unknown }>;
  names: string[];
  appendCustomEntry: (type: string, data?: unknown) => string;
  appendSessionInfo: (name: string) => string;
};

export type FakeNext = {
  record: UiRecord;
  editorText: string[];
  sent: string[];
  ui: {
    notify: (message: string, type?: string) => void;
    setEditorText: (text: string) => void;
  };
  sendUserMessage: (text: string) => Promise<void>;
};

export type ContextOptions = {
  branch?: SessionEntry[];
  mode?: string;
  idle?: boolean;
  /** `undefined` means the user cancelled the editor. */
  editorAnswer?: string | undefined;
  cancelled?: boolean;
};

export type FakeContext = {
  ctx: ExtensionCommandContext;
  record: UiRecord;
  editorCalls: Array<{ title: string; prefill: string | undefined }>;
  inputHandlers: Set<(data: string) => unknown>;
  newSessions: NewSessionOptions[];
  manager: FakeManager;
  next: FakeNext;
  /** Simulates the user pressing a key. */
  press: (data: string) => void;
};

export function createContext(options: ContextOptions = {}): FakeContext {
  const record = createUiRecord();
  const ui = recordingUi(record);
  const editorCalls: FakeContext['editorCalls'] = [];
  const inputHandlers = new Set<(data: string) => unknown>();
  const newSessions: NewSessionOptions[] = [];
  const manager: FakeManager = {
    entries: [],
    names: [],
    appendCustomEntry: (type, data) => {
      manager.entries.push({ type, data });
      return 'id';
    },
    appendSessionInfo: (name) => {
      manager.names.push(name);
      return 'id';
    },
  };
  const nextRecord = createUiRecord();
  const next: FakeNext = {
    record: nextRecord,
    editorText: [],
    sent: [],
    ui: {
      ...recordingUi(nextRecord),
      setEditorText: (text) => {
        next.editorText.push(text);
      },
    },
    sendUserMessage: async (text) => {
      next.sent.push(text);
    },
  };
  const hasAnswer = options.editorAnswer !== undefined || 'editorAnswer' in options;
  const ctx = {
    mode: options.mode ?? 'tui',
    hasUI: true,
    isIdle: () => options.idle ?? true,
    sessionManager: {
      getBranch: () => options.branch ?? [],
      getSessionFile: () => '/sessions/current.jsonl',
    },
    ui: {
      ...ui,
      onTerminalInput: (handler: (data: string) => unknown) => {
        inputHandlers.add(handler);
        return () => {
          inputHandlers.delete(handler);
        };
      },
      editor: async (title: string, prefill?: string) => {
        editorCalls.push({ title, prefill });
        return hasAnswer ? options.editorAnswer : prefill;
      },
    },
    newSession: async (opts: NewSessionOptions) => {
      newSessions.push(opts);
      if (options.cancelled === true) {
        return { cancelled: true };
      }
      await opts.setup?.(manager);
      await opts.withSession?.(next);
      return { cancelled: false };
    },
  } as unknown as ExtensionCommandContext;
  return {
    ctx,
    record,
    editorCalls,
    inputHandlers,
    newSessions,
    manager,
    next,
    press: (data) => {
      for (const handler of inputHandlers) {
        handler(data);
      }
    },
  };
}

export function createFakePi(): FakePiCore {
  return createFakePiCore();
}

function entry(message: unknown): SessionEntry {
  return { type: 'message', id: 'm', parentId: null, timestamp: '', message } as SessionEntry;
}

export function user(text: string): SessionEntry {
  return entry({ role: 'user', content: text, timestamp: 0 });
}

export function assistant(text: string, calls: ReadonlyArray<[name: string, path: string]> = []): SessionEntry {
  return entry({
    role: 'assistant',
    content: [
      { type: 'text', text },
      ...calls.map(([name, path], index) => ({
        type: 'toolCall',
        id: `c${String(index)}`,
        name,
        arguments: { path },
      })),
    ],
    timestamp: 0,
  });
}

export function compaction(
  summary: string,
  details?: { readFiles?: string[]; modifiedFiles?: string[] },
): SessionEntry {
  return {
    type: 'compaction',
    id: 'k',
    parentId: null,
    timestamp: '',
    summary,
    firstKeptEntryId: 'x',
    tokensBefore: 1,
    details,
  };
}
