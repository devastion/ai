// Starting a Subagent: a separate run of this same Agent binary (`process.execPath`), with its JSON-mode stdout read
// line by line.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import { lineReader, parseChildEvent } from './events.ts';
import type { ChildExit, ChildInvocation, Spawner } from './run.ts';

const KILL_GRACE_MS = 5000;

interface AgentCommand {
  command: string;
  args: Array<string>;
}

/**
 * The environment of a child: the parent's without the `PI_*` variables, which change what a run loads and where it
 * writes. The variable `--agent-dir` sets stays (it is a `PI_*` variable when the Agent is named `pi`).
 */
export function childEnv(
  parent: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const agentDirVariable = `${APP_NAME.toUpperCase()}_CODING_AGENT_DIR`;
  return Object.fromEntries(
    Object.entries(parent).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        (!entry[0].startsWith('PI_') || entry[0] === agentDirVariable),
    ),
  );
}

/** The command that starts this Agent again. A Bun-compiled binary reports its embedded entry as `argv[1]`. */
function agentCommand(args: ReadonlyArray<string>): AgentCommand {
  const script = process.argv[1];
  const embedded =
    script !== undefined &&
    (script.startsWith('/$bunfs/root/') ||
      /^[A-Za-z]:[\\/]~BUN[\\/]root[\\/]/.test(script));
  if (script !== undefined && !embedded && existsSync(script)) {
    return { command: process.execPath, args: [script, ...args] };
  }
  const runtime = basename(process.execPath).toLowerCase();
  if (/^(node|bun)(\.exe)?$/.test(runtime)) {
    // Running from source: the installed command.
    return { command: APP_NAME, args: [...args] };
  }
  return { command: process.execPath, args: [...args] };
}

export const spawnChild: Spawner = (
  invocation: ChildInvocation,
  { signal, timeoutMs, onEvent },
) =>
  new Promise<ChildExit>((resolve) => {
    const exit: ChildExit = {
      code: null,
      signal: null,
      spawnError: undefined,
      timedOut: false,
      aborted: false,
      stderr: '',
    };
    if (signal?.aborted === true) {
      exit.aborted = true;
      resolve(exit);
      return;
    }
    const { command, args } = agentCommand(invocation.args);
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd: invocation.cwd,
        env: invocation.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      exit.spawnError = error instanceof Error ? error.message : String(error);
      resolve(exit);
      return;
    }
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = (): void => {
      if (child.exitCode !== null || child.signalCode !== null) {
        return;
      }
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        child.kill('SIGKILL');
      }, KILL_GRACE_MS);
    };
    const onAbort = (): void => {
      exit.aborted = true;
      stop();
    };
    const timeout = setTimeout(() => {
      exit.timedOut = true;
      stop();
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });

    const stdout = lineReader((text) => {
      const event = parseChildEvent(text);
      if (event !== undefined) {
        onEvent(event);
      }
    });
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      stdout.push(chunk);
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      exit.stderr += chunk;
    });
    let settled = false;
    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      resolve(exit);
    };
    child.on('error', (error) => {
      exit.spawnError = error.message;
      finish();
    });
    child.on('close', (code, closeSignal) => {
      stdout.flush();
      exit.code = code;
      exit.signal = closeSignal;
      finish();
    });
  });
