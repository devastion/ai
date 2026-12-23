import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { StringDecoder } from 'node:string_decoder';

import { isRecord } from '@devastion/shared/json';

import { limits, notStarted } from './runner.ts';
import type { Outcome, Plan, RunPrompt } from './runner.ts';
import type { Workspace } from './stage.ts';

// One eval session. `skills` are SKILL.md paths, `files` the only paths the
// read tool may open.
export type SessionInput = {
  cwd: string;
  skills?: Array<string>;
  files?: Array<string>;
  instruction?: string;
};

export type StreamResult = {
  answer: string;
  stopReason?: string;
  tokens?: Outcome['tokens'];
  cost?: number;
  reads: Array<string>;
  turnLimit: boolean;
};

const notFound = 'agent CLI not found. Install it or set AGENT_BIN.';
const killGraceMs = 2000;
const stderrLimit = 300;
// Enough stderr to find the last line when it arrives in pieces.
const stderrKept = stderrLimit * 4;

export function agentBin(): string {
  return process.env.AGENT_BIN || 'agent';
}

function isMissing(error: unknown) {
  return isRecord(error) && error.code === 'ENOENT';
}

// Runs `bin args` and returns its stdout.
function capture(bin: string, args: Array<string>): Promise<string> {
  const { promise, resolve: done, reject } = Promise.withResolvers<string>();
  const child = spawn(bin, args, {
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    stdout += text;
  });
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    stderr += text;
  });
  child.once('error', (error) =>
    reject(isMissing(error) ? new Error(notFound) : error),
  );
  child.once('close', (code) => {
    if (code === 0) {
      done(stdout);
    } else {
      reject(
        new Error(
          `agent ${args.join(' ')} failed: ${lastLine(stderr) || `exit ${code}`}`,
        ),
      );
    }
  });
  return promise;
}

export async function agentVersion(bin: string): Promise<string> {
  return (await capture(bin, ['--version'])).trim();
}

export type AgentModel = { provider: string; id: string };

// Models `agent` can use with the keys in this environment, ignoring stored
// logins (an empty agent directory).
export async function agentModels(bin: string): Promise<Array<AgentModel>> {
  const agentDir = mkdtempSync(join(realpathSync(tmpdir()), 'agent-models-'));
  try {
    const [header, ...rows] = (
      await capture(bin, [
        '--no-bundled',
        '--agent-dir',
        agentDir,
        '--list-models',
      ])
    ).split('\n');
    if (!header?.trim().startsWith('provider')) {
      return [];
    }
    return rows.flatMap((row) => {
      const [provider, id] = row.trim().split(/\s+/u);
      return provider && id ? [{ provider, id }] : [];
    });
  } finally {
    rmSync(agentDir, { recursive: true, force: true });
  }
}

// The locked-down headless command line: no bundled or user resources, the
// given skills, and the read tool limited to the given files.
export function headlessArgs(
  model: string,
  prompt: string,
  input: SessionInput,
  agentDir: string,
): Array<string> {
  const { skills = [], files = [], instruction } = input;
  return [
    '--print',
    '--mode',
    'json',
    '--no-session',
    '--no-bundled',
    '--no-extensions',
    '--no-skills',
    '--no-prompt-templates',
    '--no-context-files',
    '--no-themes',
    '--agent-dir',
    agentDir,
    '--model',
    model,
    '--thinking',
    'off',
    ...skills.flatMap((path) => ['--skill', path]),
    // An empty list means no readable files, so no read tool at all: with
    // `--tools read` and no `--read-allow`, reads would be unrestricted.
    ...(files.length
      ? ['--tools', 'read', ...files.flatMap((file) => ['--read-allow', file])]
      : ['--no-tools']),
    ...(instruction ? ['--append-system-prompt', instruction] : []),
    prompt,
  ];
}

function lastLine(text: string) {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .findLast(Boolean)
      ?.slice(0, stderrLimit) ?? ''
  );
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// Folds pi's JSON event stream (docs/json.md in pi-coding-agent) into an
// eval result. Lines that are not JSON objects are skipped.
function streamParser(maxTurns: number, onLimit: () => void, cwd: string) {
  const reads: Array<string> = [];
  const pending = new Map<string, string>();
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
  let cost = 0;
  let assistant: Record<string, unknown> | undefined;
  let turns = 0;
  let turnLimit = false;
  const handlers: Record<string, (event: Record<string, unknown>) => void> = {
    turn_start: () => {
      turns++;
      if (turns > maxTurns && !turnLimit) {
        turnLimit = true;
        onLimit();
      }
    },
    message_end: ({ message }) => {
      if (!isRecord(message) || message.role !== 'assistant') {
        return;
      }
      assistant = message;
      const usage = isRecord(message.usage) ? message.usage : {};
      tokens.input += number(usage.input);
      tokens.output += number(usage.output);
      tokens.cacheRead += number(usage.cacheRead);
      tokens.cacheWrite += number(usage.cacheWrite);
      tokens.total += number(usage.totalTokens);
      cost += number(isRecord(usage.cost) ? usage.cost.total : undefined);
    },
    tool_execution_start: ({ toolCallId, toolName, args }) => {
      const path = isRecord(args) ? args.path : undefined;
      if (
        toolName === 'read' &&
        typeof toolCallId === 'string' &&
        typeof path === 'string'
      ) {
        pending.set(toolCallId, resolve(cwd, path));
      }
    },
    tool_execution_end: ({ toolCallId, isError }) => {
      const path =
        typeof toolCallId === 'string' ? pending.get(toolCallId) : undefined;
      if (path !== undefined && isError === false) {
        reads.push(path);
      }
    },
  };
  return {
    push(line: string) {
      if (!line.startsWith('{')) {
        return;
      }
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (isRecord(event) && typeof event.type === 'string') {
        handlers[event.type]?.(event);
      }
    },
    result(): StreamResult {
      const content = Array.isArray(assistant?.content)
        ? assistant.content
        : [];
      const stopReason = assistant?.stopReason;
      return {
        answer: content
          .flatMap((part: unknown) =>
            isRecord(part) &&
            part.type === 'text' &&
            typeof part.text === 'string'
              ? [part.text]
              : [],
          )
          .join(''),
        ...(typeof stopReason === 'string' ? { stopReason } : null),
        ...(assistant ? { tokens: { ...tokens }, cost } : null),
        reads: [...reads],
        turnLimit,
      };
    },
  };
}

export async function parseStream(
  lines: AsyncIterable<string>,
  maxTurns: number,
  onLimit: () => void,
  cwd = process.cwd(),
): Promise<StreamResult> {
  const parser = streamParser(maxTurns, onLimit, cwd);
  await Array.fromAsync(lines, (line) => parser.push(line));
  return parser.result();
}

// Splits a byte stream into records on LF only; JSON strings may contain
// Unicode line separators, so readline is not used.
function lineSplitter(onLine: (line: string) => void) {
  const decoder = new StringDecoder('utf8');
  let tail = '';
  const emit = (text: string) => {
    const parts = (tail + text).split('\n');
    tail = parts.pop() ?? '';
    // Drops the CR of a CRLF ending: "{}\r" becomes "{}"; "{\r}" is kept.
    parts.forEach((part) => onLine(part.replace(/\r$/u, '')));
  };
  return {
    write: (chunk: Buffer) => emit(decoder.write(chunk)),
    end: () => emit(`${decoder.end()}\n`),
  };
}

type Exit = { code: number | null; error?: unknown };

// Runs each eval session as one `agent` process.
export function agentRunner(
  workspace: Workspace,
  model: string,
  stop: AbortSignal,
  plan: Plan,
): RunPrompt {
  const remaining = { ...plan };
  return async (role, prompt, input) => {
    if (stop.aborted) {
      return {
        status: 'cancelled',
        error: notStarted,
        durationMs: 0,
        reads: [],
      };
    }
    if (remaining[role]-- < 1) {
      throw new Error(`Exceeded ${role} session budget`);
    }
    const started = performance.now();
    const timeout = AbortSignal.timeout(limits.timeoutMs);
    const signal = AbortSignal.any([stop, timeout]);
    const maxTurns = role === 'solver' ? limits.solverTurns : 1;

    const child = spawn(
      agentBin(),
      headlessArgs(model, prompt, input, workspace.agentDir),
      {
        cwd: input.cwd,
        env: process.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let escalation: NodeJS.Timeout | undefined;
    const kill = () => {
      if (child.exitCode !== null || child.signalCode !== null || escalation) {
        return;
      }
      child.kill('SIGTERM');
      escalation = setTimeout(() => child.kill('SIGKILL'), killGraceMs);
    };
    const parser = streamParser(maxTurns, kill, input.cwd);
    const lines = lineSplitter((line) => parser.push(line));
    let stderr = '';
    child.stdout.on('data', lines.write);
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      stderr = (stderr + text).slice(-stderrKept);
    });
    signal.addEventListener('abort', kill, { once: true });
    const exit = await new Promise<Exit>((done) => {
      child.once('error', (error) => done({ code: null, error }));
      child.once('close', (code) => done({ code }));
    });
    signal.removeEventListener('abort', kill);
    clearTimeout(escalation);
    lines.end();

    const result = parser.result();
    const evidence = {
      durationMs: Math.round(performance.now() - started),
      ...(result.tokens ? { tokens: result.tokens } : null),
      ...(result.cost === undefined ? null : { cost: result.cost }),
      reads: result.reads,
    };
    if (stop.aborted) {
      return { status: 'cancelled', error: 'Interrupted', ...evidence };
    }
    if (timeout.aborted) {
      return {
        status: 'timeout',
        error: 'Eval session deadline exceeded',
        ...evidence,
      };
    }
    if (result.turnLimit) {
      return { status: 'error', error: 'Eval turn limit reached', ...evidence };
    }
    if (exit.error !== undefined) {
      return {
        status: 'error',
        error: isMissing(exit.error) ? notFound : 'Could not start agent CLI',
        ...evidence,
      };
    }
    if (result.stopReason === 'length') {
      return {
        status: 'error',
        error: 'Model output token limit reached',
        ...evidence,
      };
    }
    if (result.stopReason === 'stop' && exit.code === 0) {
      return { status: 'ok', answer: result.answer, ...evidence };
    }
    const detail = lastLine(stderr);
    return {
      status: 'error',
      error:
        exit.code !== 0 && detail
          ? `agent exited with code ${exit.code}: ${detail}`
          : 'Model session failed; check model availability, provider credentials and quota',
      ...evidence,
    };
  };
}
