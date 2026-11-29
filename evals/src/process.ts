/* oxlint-disable no-magic-numbers, no-process-exit, avoid-new -- signal forwarding must exit the runner; one event-driven spawn wrapper; exit codes and timeouts are literal */
import { spawn } from 'node:child_process';

export type RunProcessOptions = {
  bin: string;
  argv: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdin: string;
  timeoutMs: number;
  onStdout: (chunk: Buffer) => void;
  /** Delay between SIGTERM and SIGKILL on timeout. */
  killGraceMs?: number | undefined;
  stderrCapBytes?: number | undefined;
};

export type RunProcessResult = {
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  spawnError?: string | undefined;
  stderr: string;
  durationMs: number;
};

// pi runs detached (own process group) so a timeout can kill everything the
// agent started. Detached children don't receive the terminal's Ctrl+C, so the
// runner's signal handlers forward it to every live group.
const liveGroups = new Set<number>();
let handlersInstalled = false;

function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // ESRCH: the group is already gone.
  }
}

function forward(signal: NodeJS.Signals, exitCode: number): () => void {
  return () => {
    for (const pid of liveGroups) {
      killGroup(pid, 'SIGTERM');
    }
    setTimeout(() => {
      for (const pid of liveGroups) {
        killGroup(pid, 'SIGKILL');
      }
      process.exit(exitCode);
    }, 1000).unref();
    if (liveGroups.size === 0) {
      process.exit(exitCode);
    }
    process.stderr.write(`\nskill-evals: ${signal}, stopping pi processes…\n`);
  };
}

function installSignalHandlers(): void {
  if (handlersInstalled) {
    return;
  }
  handlersInstalled = true;
  process.once('SIGINT', forward('SIGINT', 130));
  process.once('SIGTERM', forward('SIGTERM', 143));
  process.once('exit', () => {
    for (const pid of liveGroups) {
      killGroup(pid, 'SIGKILL');
    }
  });
}

export async function runProcess(options: RunProcessOptions): Promise<RunProcessResult> {
  installSignalHandlers();
  const stderrCap = options.stderrCapBytes ?? 64 * 1024;
  const killGraceMs = options.killGraceMs ?? 5000;
  const started = performance.now();

  const result = await new Promise<RunProcessResult>((resolve) => {
    let stderr = '';
    let timedOut = false;
    let spawnError: string | undefined;
    let killTimer: NodeJS.Timeout | undefined;

    const child = spawn(options.bin, [...options.argv], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    const { pid } = child;
    if (pid !== undefined) {
      liveGroups.add(pid);
    }

    const timeout = setTimeout(() => {
      timedOut = true;
      if (pid === undefined) {
        return;
      }
      killGroup(pid, 'SIGTERM');
      killTimer = setTimeout(() => {
        killGroup(pid, 'SIGKILL');
      }, killGraceMs);
    }, options.timeoutMs);

    child.on('error', (error) => {
      spawnError = error.message;
    });
    child.stdin.on('error', () => {
      // EPIPE when pi exits before reading stdin; the exit code reports it.
    });
    child.stdout.on('data', (chunk: Buffer) => {
      options.onStdout(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > stderrCap) {
        stderr = stderr.slice(-stderrCap);
      }
    });
    child.on('exit', () => {
      // Background processes the agent left behind would hold stdout open and
      // keep "close" from firing. pi is done; clean up its group.
      if (pid !== undefined) {
        killGroup(pid, 'SIGKILL');
      }
    });
    child.on('close', (code, signal) => {
      clearTimeout(timeout);
      if (killTimer) {
        clearTimeout(killTimer);
      }
      if (pid !== undefined) {
        liveGroups.delete(pid);
      }
      resolve({
        code,
        signal,
        timedOut,
        spawnError,
        stderr,
        durationMs: Math.round(performance.now() - started),
      });
    });

    child.stdin.end(options.stdin);
  });
  return result;
}
