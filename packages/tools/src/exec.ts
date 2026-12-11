// Runs one command as an argv array (never through a shell) in its own process group and captures its output.
import { spawn } from 'node:child_process';

export interface CommandResult {
  /** exit: the command ran to its end (any exit code); the others: it did not, and `note` says why. */
  status: 'exit' | 'missing' | 'timeout' | 'cancelled' | 'error';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  note?: string;
}

const MAX_OUTPUT = 16 * 1024 * 1024;
const GROUP = process.platform !== 'win32';

/** Kills the group of `pid` (the command and what it started), or the process itself where groups do not exist. */
export function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    if (GROUP) {
      process.kill(-pid, signal);
    } else {
      process.kill(pid, signal);
    }
  } catch {
    // The group already exited between the check and the kill.
  }
}

export function runCommand(
  argv: ReadonlyArray<string>,
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<CommandResult> {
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
      if (child.pid !== undefined) {
        killGroup(child.pid, 'SIGKILL');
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
        status: error.code === 'ENOENT' ? 'missing' : 'error',
        exitCode: null,
        stdout,
        stderr,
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
          status: 'cancelled',
          exitCode: null,
          stdout,
          stderr,
          note: 'cancelled',
        });
      } else if (timedOut) {
        resolve({
          status: 'timeout',
          exitCode: null,
          stdout,
          stderr,
          note: `stopped after ${timeoutMs / 1000} s`,
        });
      } else {
        resolve({ status: 'exit', exitCode: code, stdout, stderr });
      }
    });
  });
}
