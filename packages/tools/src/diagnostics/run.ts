// Runs one checker in the project and parses its output.
import { spawn } from 'node:child_process';
import type { CheckerName } from '../config.ts';
import { PARSERS } from './parse.ts';
import type { Diagnostic } from './parse.ts';

export interface CheckerRun {
  name: CheckerName;
  /** ok: ran and its output parsed (diagnostics may be empty); failed/missing/timeout: no diagnostics from it. */
  status: 'ok' | 'failed' | 'missing' | 'timeout';
  exitCode: number | null;
  diagnostics: Array<Diagnostic>;
  /** For failures: the start of the checker's output. */
  note?: string;
}

const MAX_OUTPUT = 16 * 1024 * 1024;
// The checker gets its own process group, so a timeout or cancel also stops what wrappers such as `uv run` started.
const GROUP = process.platform !== 'win32';

export function runChecker(
  name: CheckerName,
  argv: ReadonlyArray<string>,
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<CheckerRun> {
  return new Promise((resolve) => {
    const [command = '', ...args] = argv;
    const child = spawn(command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: GROUP,
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let cancelled = false;
    const kill = (): void => {
      // Not gated on the child's exit: a grandchild may still hold the output pipes open.
      if (child.pid === undefined) {
        return;
      }
      try {
        if (GROUP) {
          process.kill(-child.pid, 'SIGKILL');
        } else {
          child.kill('SIGKILL');
        }
      } catch {
        // The group already exited between the check and the kill.
      }
    };
    const onAbort = (): void => {
      cancelled = true;
      kill();
    };
    if (signal?.aborted) {
      onAbort();
    } else {
      signal?.addEventListener('abort', onAbort, { once: true });
    }
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) {
        stdout += chunk;
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < MAX_OUTPUT) {
        stderr += chunk;
      }
    });
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({
        name,
        status: error.code === 'ENOENT' ? 'missing' : 'failed',
        exitCode: null,
        diagnostics: [],
        note:
          error.code === 'ENOENT'
            ? `${command} is not installed or not on PATH`
            : error.message,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (cancelled) {
        resolve({
          name,
          status: 'failed',
          exitCode: null,
          diagnostics: [],
          note: 'cancelled',
        });
        return;
      }
      if (timedOut) {
        resolve({
          name,
          status: 'timeout',
          exitCode: null,
          diagnostics: [],
          note: `stopped after ${timeoutMs / 1000} s`,
        });
        return;
      }
      // tsc and ty report on stdout, the JSON reporters too; some print parse errors on stderr.
      const diagnostics = PARSERS[name](stdout.trim() === '' ? stderr : stdout);
      const failed = code !== 0 && diagnostics.length === 0;
      resolve({
        name,
        status: failed ? 'failed' : 'ok',
        exitCode: code,
        diagnostics,
        ...(failed && { note: (stderr.trim() || stdout.trim()).slice(0, 600) }),
      });
    });
  });
}
