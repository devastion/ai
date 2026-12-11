import { execFile } from 'node:child_process';

export interface GitRun {
  ok: boolean;
  missing: boolean;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  input?: string;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_BUFFER = 16 * 1024 * 1024;
const LEADING = [
  '-c',
  'core.pager=cat',
  '-c',
  'color.ui=never',
  '-c',
  'core.quotePath=false',
  '--no-optional-locks',
];
const ENVIRONMENT = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_EDITOR: 'true',
  GIT_SEQUENCE_EDITOR: 'true',
  LC_ALL: 'C',
};

export function runGit(
  cwd: string,
  args: ReadonlyArray<string>,
  options: RunOptions = {},
): Promise<GitRun> {
  return new Promise((resolve) => {
    const child = execFile(
      'git',
      [...LEADING, ...args],
      {
        cwd,
        env: { ...process.env, ...ENVIRONMENT },
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: options.signal,
      },
      (error, stdout, stderr) => {
        const missing = error?.code === 'ENOENT';
        resolve({
          ok: error === null,
          missing,
          stdout,
          stderr: (stderr.trim() || error?.message || '').trim(),
        });
      },
    );
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    }
  });
}
