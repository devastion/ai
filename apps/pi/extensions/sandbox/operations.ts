import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BashOperations } from '@earendil-works/pi-coding-agent';
import { createLocalBashOperations } from '@earendil-works/pi-coding-agent';

import { darwin } from './darwin.ts';
import { linux } from './linux.ts';
import { policy } from './policy.ts';
import type { Policy, SandboxMode } from './policy.ts';

async function run(
  config: Policy,
  command: string,
  signal: AbortSignal,
  onData: (data: Buffer) => void,
) {
  const { executable, args } =
    process.platform === 'darwin'
      ? darwin(config)
      : await linux(config, signal);
  signal.throwIfAborted();
  const child = spawn(executable, [...args, command], {
    cwd: config.root,
    env: config.env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let drain: ReturnType<typeof setTimeout> | undefined;
  function closePipes() {
    child.stdout.destroy();
    child.stderr.destroy();
  }
  function stop() {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
  }
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  function abort() {
    stop();
    closePipes();
  }
  signal.addEventListener('abort', abort, { once: true });

  child.once('exit', () => {
    stop();
    drain = setTimeout(closePipes, 250);
  });
  try {
    await once(child, 'close');
    const killed = child.signalCode;
    return {
      exitCode:
        child.exitCode ?? (killed ? 128 + constants.signals[killed] : 1),
    };
  } catch {
    throw new Error('Cannot start the sandbox backend. Run /sandbox doctor.');
  } finally {
    clearTimeout(drain);
    signal.removeEventListener('abort', abort);
  }
}

export function sandboxOperations(
  current: () => SandboxMode,
  shellPath?: string,
  shutdown?: AbortSignal,
): BashOperations {
  return {
    async exec(command, cwd, options) {
      const mode = current();
      if (mode === 'off') {
        return createLocalBashOperations({ shellPath }).exec(
          command,
          cwd,
          options,
        );
      }
      if (process.platform !== 'darwin' && process.platform !== 'linux') {
        throw new Error('Sandbox requires macOS or Linux.');
      }
      const { timeout, signal, onData } = options;
      if (
        timeout !== undefined &&
        (!Number.isFinite(timeout) ||
          timeout <= 0 ||
          timeout * 1000 > 2_147_483_647)
      ) {
        throw new Error('Invalid sandbox timeout.');
      }
      const deadline = new AbortController();
      const abort = AbortSignal.any([
        deadline.signal,
        ...(signal ? [signal] : []),
        ...(shutdown ? [shutdown] : []),
      ]);
      const timer =
        timeout === undefined
          ? undefined
          : setTimeout(() => deadline.abort(), timeout * 1000);
      let temp: string | undefined;
      try {
        abort.throwIfAborted();
        let scratch = '/tmp';
        if (process.platform === 'darwin') {
          temp = await mkdtemp(join(tmpdir(), 'pi-sandbox-'));
          scratch = await realpath(temp);
          await mkdir(join(scratch, 'home'), { mode: 0o700 });
        }
        const result = await run(
          policy(mode, cwd, scratch, shellPath),
          command,
          abort,
          onData,
        );
        abort.throwIfAborted();
        return result;
      } catch (error) {
        if (!abort.aborted) {
          throw error;
        }
        throw new Error(
          deadline.signal.aborted ? `timeout:${timeout}` : 'aborted',
          { cause: error },
        );
      } finally {
        clearTimeout(timer);
        if (temp) {
          await rm(temp, { recursive: true, force: true });
        }
      }
    },
  };
}
