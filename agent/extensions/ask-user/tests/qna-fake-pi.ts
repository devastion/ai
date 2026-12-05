import { createFakePiCore, deferred } from '@devastion/pi-lib/testing';
import { vi } from 'vitest';

import askUser from '../src/index.ts';

type Input = (data: string) => { consume?: boolean } | undefined;
type Result = { stopReason: string; content: Array<{ type: string; text: string }> };

export function assistant(stopReason: string): unknown {
  return { type: 'message', message: { role: 'assistant', stopReason, content: [{ type: 'text', text: 'Why?' }] } };
}

export function setup(): {
  pi: ReturnType<typeof createFakePiCore>;
  state: { editor: string; leaf: string; session: string; idle: boolean; branch: unknown[] };
  ctx: {
    hasUI: boolean;
    mode: string;
    model: object | undefined;
    isIdle: () => boolean;
    ui: {
      getEditorText: () => string;
      setEditorText: (text: string) => void;
      notify: ReturnType<typeof vi.fn<(message: string, type?: string) => void>>;
      onTerminalInput: (handler: Input) => () => void;
    };
    sessionManager: { getBranch: () => unknown[]; getLeafId: () => string; getSessionId: () => string };
    modelRegistry: { streamSimple: ReturnType<typeof vi.fn> };
  };
  response: ReturnType<typeof deferred<Result>>;
  listeners: Set<Input>;
} {
  const pi = createFakePiCore();
  askUser(pi.api);
  const state = { editor: '', leaf: 'leaf', session: 'session', idle: true, branch: [assistant('stop')] };
  const response = deferred<Result>();
  const listeners = new Set<Input>();
  const ctx = {
    hasUI: true,
    mode: 'tui',
    model: {} as object | undefined,
    isIdle: () => state.idle,
    ui: {
      getEditorText: () => state.editor,
      setEditorText: (text: string) => {
        state.editor = text;
      },
      notify: vi.fn<(message: string, type?: string) => void>(),
      onTerminalInput: (handler: Input) => {
        listeners.add(handler);
        return () => {
          listeners.delete(handler);
        };
      },
    },
    sessionManager: { getBranch: () => state.branch, getLeafId: () => state.leaf, getSessionId: () => state.session },
    modelRegistry: {
      streamSimple: vi.fn<() => { result: () => Promise<Result> }>(() => ({ result: () => response.promise })),
    },
  };
  return { pi, state, ctx, response, listeners };
}

export function result(text = '{"questions":["Why?"]}'): Result {
  return { stopReason: 'stop', content: [{ type: 'text', text }] };
}
