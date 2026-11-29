/* oxlint-disable typescript/promise-function-async -- test doubles resolve with values and are partial fakes of pi's API */
/* oxlint-disable typescript/strict-void-return -- rmSync-style cleanup callbacks are fine here */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { ExecResult } from '@earendil-works/pi-coding-agent';

import type { Config } from '../src/config.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { createWorktreeExtension } from '../src/index.ts';

const run = promisify(execFile);

/** Real git against temp directories only, with HOME and global git config isolated. */
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.com',
};

export async function sh(cwd: string, command: string, args: string[]): Promise<string> {
  const { stdout } = await run(command, args, { cwd, env: GIT_ENV });
  return stdout.trim();
}

export async function execReal(
  command: string,
  args: string[],
  options?: { cwd?: string; timeout?: number; signal?: AbortSignal },
): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await run(command, args, {
      cwd: options?.cwd,
      env: GIT_ENV,
      timeout: options?.timeout,
      signal: options?.signal,
    });
    return { stdout, stderr, code: 0, killed: false, truncated: false };
  } catch (error: unknown) {
    const failure = error as { stdout?: string; stderr?: string; code?: number };
    return {
      stdout: failure.stdout ?? '',
      stderr: failure.stderr ?? String(error),
      code: typeof failure.code === 'number' ? failure.code : 1,
      killed: false,
      truncated: false,
    };
  }
}

export type Sandbox = { readonly base: string; readonly repo: string; cleanup: () => void };

/** `<base>/repo` is a git repo on `main` with one commit; worktrees land in `<base>/repo.worktrees`. */
export async function createSandbox(): Promise<Sandbox> {
  const prefix = join(tmpdir(), 'wt-test-');
  const base = realpathSync(mkdtempSync(prefix));
  const repo = join(base, 'repo');
  mkdirSync(repo);
  await sh(repo, 'git', ['init', '-q', '-b', 'main']);
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  await sh(repo, 'git', ['add', '.']);
  await sh(repo, 'git', ['commit', '-q', '-m', 'init']);
  return {
    base,
    repo,
    cleanup: () => {
      rmSync(base, { recursive: true, force: true });
    },
  };
}

export type Answers = {
  confirm?: boolean | boolean[];
  select?: string;
  input?: string;
};

export type HarnessOptions = {
  cwd: string;
  config?: Partial<Config>;
  answers?: Answers;
  hasUI?: boolean;
  /** Makes the clipboard fake reject, as when no clipboard is available. */
  clipboardFails?: boolean;
  /** The abort signal of the running command. */
  signal?: AbortSignal;
};

export function createHarness(options: HarnessOptions) {
  const execOptions: Array<{ cwd?: string; timeout?: number; signal?: AbortSignal } | undefined> = [];
  const core = createFakePiCore({
    api: {
      exec: (command: string, args: string[], o: { cwd?: string; timeout?: number; signal?: AbortSignal }) => {
        execOptions.push(o);
        return execReal(command, args, o);
      },
    },
  });
  const record = createUiRecord();
  const prompts: Array<{ kind: string; title: string; message?: string }> = [];
  const answers = options.answers ?? {};
  const confirms = Array.isArray(answers.confirm) ? [...answers.confirm] : undefined;
  const config: Config = { ...DEFAULT_CONFIG, ...options.config };

  const clipboard: string[] = [];

  createWorktreeExtension(core.api, {
    loadConfig: () => Promise.resolve({ config, warnings: [] }),
    copyToClipboard: (text: string) => {
      if (options.clipboardFails === true) {
        return Promise.reject(new Error('no clipboard'));
      }
      clipboard.push(text);
      return Promise.resolve();
    },
  });

  function ctx(cwd = options.cwd) {
    return {
      cwd,
      signal: options.signal,
      hasUI: options.hasUI ?? true,
      sessionManager: {
        getEntries: () =>
          core.entries.map((entry) => ({
            type: 'custom',
            customType: entry.type,
            data: entry.data,
          })),
      },
      ui: {
        ...recordingUi(record),
        confirm: (title: string, message: string) => {
          prompts.push({ kind: 'confirm', title, message });
          const next = confirms === undefined ? answers.confirm : confirms.shift();
          return Promise.resolve(next === true);
        },
        select: (title: string, choices: string[]) => {
          prompts.push({ kind: 'select', title, message: choices.join('|') });
          return Promise.resolve(answers.select);
        },
        input: (title: string) => {
          prompts.push({ kind: 'input', title });
          return Promise.resolve(answers.input);
        },
      },
    };
  }

  return {
    core,
    prompts,
    clipboard,
    execOptions,
    notifications: record.notifications,
    last: () => record.notifications.at(-1)?.message ?? '',
    command: (args: string, cwd?: string) => core.command('worktree', args, ctx(cwd)),
    start: () => core.emit('session_start', { type: 'session_start' }, ctx()),
    ctx,
  };
}

export type Harness = ReturnType<typeof createHarness>;
