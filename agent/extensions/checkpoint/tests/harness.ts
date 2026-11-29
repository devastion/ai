/* oxlint-disable typescript/require-await, require-await -- test doubles return resolved promises */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseConfig } from '../src/config.ts';
import { createCheckpoint } from '../src/index.ts';
import type { Checkpoint } from '../src/index.ts';
import { realGitRunner, shadowDirFor } from '../src/shadow.ts';
import type { GitRunner } from '../src/shadow.ts';
import { createContext, createFakePi, createFakeUi } from './fake-pi.ts';
import type { ContextOptions, FakeContext, FakePi, FakeUi } from './fake-pi.ts';
import { createWorkspace } from './workspace.ts';
import type { Workspace } from './workspace.ts';

export type Session = {
  pi: FakePi;
  ui: FakeUi;
  ctx: FakeContext;
  ext: Checkpoint;
  workspace: Workspace;
  turn: number;
  /** Starts the session. */
  start: () => Promise<void>;
  /** Emits `turn_start` with the next index. */
  nextTurn: () => Promise<void>;
  /** Emits a `tool_call`. */
  tool: (toolName: string, input?: unknown) => Promise<void>;
  command: (name: string, args?: string) => Promise<void>;
  shadowDir: () => Promise<string>;
};

export type SessionOptions = {
  workspace?: Workspace;
  config?: unknown;
  run?: GitRunner;
  context?: Partial<ContextOptions>;
  loadWarnings?: boolean;
};

export function createSession(options: SessionOptions = {}): Session {
  const workspace = options.workspace ?? createWorkspace();
  const pi = createFakePi();
  const ui = createFakeUi();
  const ext = createCheckpoint({
    run: options.run ?? realGitRunner,
    root: () => workspace.shadowRoot,
    loadConfig: async () => parseConfig(options.config ?? {}, 'checkpoint.json'),
  });
  ext.install(pi.api);
  const ctx = createContext(pi, ui, { cwd: workspace.project, ...options.context });
  const session: Session = {
    pi,
    ui,
    ctx,
    ext,
    workspace,
    turn: -1,
    start: async () => {
      await pi.emit('session_start', { type: 'session_start', reason: 'startup' }, ctx);
      await ext.settled();
    },
    nextTurn: async () => {
      session.turn += 1;
      await pi.emit('turn_start', { type: 'turn_start', turnIndex: session.turn, timestamp: 0 }, ctx);
    },
    tool: async (toolName, input = {}) => {
      await pi.emit('tool_call', { type: 'tool_call', toolCallId: 'x', toolName, input }, ctx);
    },
    command: async (name, args = '') => {
      await pi.command(name, args, ctx);
      await ext.settled();
    },
    shadowDir: async () => shadowDirFor(workspace.shadowRoot, workspace.project),
  };
  return session;
}

export function warnings(ui: FakeUi): string[] {
  return ui.notifications.filter((note) => note.type === 'warning').map((note) => note.message);
}

export function messagesOf(ui: FakeUi): string[] {
  return ui.notifications.map((note) => note.message);
}

export function readProject(project: string, path: string): string | undefined {
  const full = join(project, path);
  return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
}

export function shadowFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir) : [];
}
