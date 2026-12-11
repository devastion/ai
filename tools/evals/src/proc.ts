import { spawn } from 'node:child_process';

export interface Proc {
  code: number | null;
  stdout: string;
  stderr: string;
}

export function exec(
  command: string,
  args: ReadonlyArray<string>,
  options: {
    cwd?: string;
    env: NodeJS.ProcessEnv;
    stopWhen?: (stdout: string) => boolean;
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
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      stdout += d;
      if (options.stopWhen?.(stdout)) {
        child.kill('SIGTERM');
      }
    });
    child.stderr.setEncoding('utf8').on('data', (d: string) => {
      stderr += d;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

export const quote = (value: string): string =>
  `'${value.replaceAll("'", String.raw`'\''`)}'`;
