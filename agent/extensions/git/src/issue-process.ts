import { spawn } from 'node:child_process';
import { once } from 'node:events';

const MAX_OUTPUT_BYTES = 131_072;
const TIMEOUT_MS = 5000;
const KILL_GRACE_MS = 250;

export async function runIssueProcess(
  command: string,
  args: string[],
  cwd: string,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  const child = spawn(command, args, {
    cwd,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !key.startsWith('GIT_') && key !== 'GH_HOST' && key !== 'GH_REPO',
        ),
      ),
      GIT_TERMINAL_PROMPT: '0',
      GH_PROMPT_DISABLED: '1',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GH_PAGER: 'cat',
      PAGER: 'cat',
    },
  });
  const stdout: Buffer[] = [];
  let outBytes = 0;
  let errBytes = 0;
  let failed = false;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  function stop(): void {
    if (failed) {
      return;
    }
    failed = true;
    child.kill('SIGTERM');
    killTimer = setTimeout(() => {
      child.kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
    }, KILL_GRACE_MS);
  }
  function hasFailed(): boolean {
    return failed;
  }
  function collectOut(chunk: Buffer): void {
    outBytes += chunk.length;
    if (outBytes > MAX_OUTPUT_BYTES) {
      stop();
    } else {
      stdout.push(chunk);
    }
  }
  function collectErr(chunk: Buffer): void {
    errBytes += chunk.length;
    if (errBytes > MAX_OUTPUT_BYTES) {
      stop();
    }
  }
  child.stdout.on('data', collectOut);
  child.stderr.on('data', collectErr);
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, TIMEOUT_MS);
  if (signal.aborted) {
    stop();
  }
  try {
    const result: unknown[] = await once(child, 'close');
    if (hasFailed() || result[0] !== 0) {
      throw new Error('Issue completion process failed');
    }
    return Buffer.concat(stdout).toString('utf8');
  } finally {
    clearTimeout(timer);
    if (killTimer !== undefined) {
      clearTimeout(killTimer);
    }
    signal.removeEventListener('abort', stop);
    child.stdout.off('data', collectOut);
    child.stderr.off('data', collectErr);
  }
}
