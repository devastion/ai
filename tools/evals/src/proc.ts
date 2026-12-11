import { spawn } from 'node:child_process';

export interface Proc {
  code: number | null;
  stdout: string;
  stderr: string;
  stopped: boolean;
}

export function exec(
  command: string,
  args: ReadonlyArray<string>,
  options: {
    cwd?: string;
    env: NodeJS.ProcessEnv;
    stopWhen?: (stdout: string) => boolean;
    timeoutMs?: number;
  },
): Promise<Proc> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let stopped = false;
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => child.kill('SIGTERM'), options.timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      stdout += d;
      if (!stopped && options.stopWhen?.(stdout)) {
        stopped = true;
        child.kill('SIGTERM');
      }
    });
    child.stderr.setEncoding('utf8').on('data', (d: string) => {
      stderr += d;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, stopped });
    });
  });
}

export const quote = (value: string): string =>
  `'${value.replaceAll("'", String.raw`'\''`)}'`;
