import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Core } from '../src/core.ts';
import { createHammerspoon } from '../src/index.ts';
import type { LoadConfig } from '../src/types.ts';

export type ContextOptions = {
  cwd?: string;
  hasUI?: boolean;
  /** `undefined` makes an in-memory session with a random id. */
  sessionFile?: string | undefined;
  model?: { provider: string; id: string } | undefined;
};

export type SetupOptions = {
  loadConfig: LoadConfig;
  sessionName?: string | undefined;
  context?: ContextOptions;
};

export type FakePi = {
  core: Core;
  ctx: ExtensionContext;
  titles: string[];
  /** Session entries `agent_settled` reads; push to it between runs. */
  branch: unknown[];
  emit: (name: string, event?: unknown) => Promise<void>;
  handlerCount: (name: string) => number;
};

function buildContext(options: ContextOptions, titles: string[], branch: unknown[]): ExtensionContext {
  const sessionFile = 'sessionFile' in options ? options.sessionFile : '/sessions/one.jsonl';
  const model = 'model' in options ? options.model : { provider: 'anthropic', id: 'claude' };
  return {
    cwd: options.cwd ?? '/work/project',
    hasUI: options.hasUI ?? true,
    model,
    ui: {
      setTitle: (title: string) => {
        titles.push(title);
      },
    },
    sessionManager: {
      getSessionFile: () => sessionFile,
      getBranch: () => branch,
    },
  } as unknown as ExtensionContext;
}

/** One extension instance on its own fake pi, as one factory call during startup or `/reload`. */
export function createFakePi(options: SetupOptions): FakePi {
  const titles: string[] = [];
  const branch: unknown[] = [];
  const sessionName = 'sessionName' in options ? options.sessionName : 'my session';
  const pi = createFakePiCore({ api: { getSessionName: () => sessionName } });
  const core = createHammerspoon(pi.api, { loadConfig: options.loadConfig });
  const ctx = buildContext(options.context ?? {}, titles, branch);
  return {
    core,
    ctx,
    titles,
    branch,
    emit: async (name, event = {}) => {
      await pi.emit(name, event, ctx);
    },
    handlerCount: pi.handlerCount,
  };
}

export function assistantEntry(text: string, stopReason = 'stop', errorMessage?: string): unknown {
  return {
    type: 'message',
    message: { role: 'assistant', stopReason, errorMessage, content: [{ type: 'text', text }] },
  };
}

export function assistantMessage(text: string): unknown {
  return { message: { role: 'assistant', content: [{ type: 'text', text }] } };
}
