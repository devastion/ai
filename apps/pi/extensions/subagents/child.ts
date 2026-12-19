import { spawn } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { extensionPath as resolveExtension } from '@devastion/resources/discovery';
import { asRecord } from '@devastion/shared/json';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { loadProjectContextFiles } from '@earendil-works/pi-coding-agent';

import type { SandboxState } from '../../lib/events.ts';
import { redact } from '../../lib/secrets.ts';
import { resolveAgent } from '../../lib/subagent-agents.ts';
import { cleanText } from '../../lib/text.ts';

export interface Task {
  agent: string;
  task: string;
  review?: boolean;
  remote?: boolean;
  sandbox?: SandboxState;
  // Parent approval grant as `level@epochMs`; never set for review agents.
  approvals?: string;
  mask?: typeof redact;
}

const reviewTools = new Set(['read', 'grep', 'find', 'ls']);
const recordLimit = 16 * 1024 * 1024;
const outputLimit = 32 * 1024;
const truncation = '\n[Subagent output truncated.]';
const traceparent = /^[\da-f]{2}-[\da-f]{32}-[\da-f]{16}-[\da-f]{2}$/u;
const tracestate = /^[\u0020-\u007e]{1,512}$/u;

type TraceCarrier = Record<string, unknown>;

// The parent records the child's usage on its dispatch row, so the child skips
// its local store and only continues the parent's trace for OpenTelemetry.
export function childEnvironment(
  carrier: TraceCarrier,
  tools: ReadonlyArray<string> = [],
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PI_TELEMETRY_STORE: '0' };
  const allowed = [
    'PATH',
    'HOME',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'LC_ALL',
    'USER',
    'SHELL',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'PI_CODING_AGENT_DIR',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
    'NODE_EXTRA_CA_CERTS',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    'PI_TELEMETRY',
    'OTEL_SDK_DISABLED',
    'OTEL_METRICS_EXPORTER',
    'OTEL_TRACES_EXPORTER',
    'OTEL_EXPORTER_OTLP_PROTOCOL',
    'OTEL_EXPORTER_OTLP_TRACES_PROTOCOL',
    'OTEL_EXPORTER_OTLP_METRICS_PROTOCOL',
    'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT',
    'OTEL_EXPORTER_OTLP_METRICS_HEADERS',
    'OTEL_EXPORTER_OTLP_ENDPOINT',
    'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
    'OTEL_SERVICE_NAME',
    'ANTHROPIC_OAUTH_TOKEN',
    'AWS_BEARER_TOKEN_BEDROCK',
    'AWS_REGION',
    'AWS_DEFAULT_REGION',
    'AZURE_OPENAI_ENDPOINT',
    'AZURE_OPENAI_API_KEY',
    ...[
      'ANTHROPIC',
      'OPENAI',
      'DEEPSEEK',
      'GEMINI',
      'MISTRAL',
      'GROQ',
      'CEREBRAS',
      'XAI',
      'OPENROUTER',
      'AI_GATEWAY',
      'ZAI',
      'OPENCODE',
      'FIREWORKS',
      'TOGETHER',
      'KIMI',
      'MINIMAX',
      'NVIDIA',
    ].map((name) => `${name}_API_KEY`),
    ...(tools.includes('web_search') || tools.includes('web_fetch')
      ? ['EXA_API_KEY']
      : []),
    ...(tools.includes('docs_fetch') ? ['CONTEXT7_API_KEY'] : []),
    ...(tools.includes('github')
      ? ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_CONFIG_DIR']
      : []),
  ];
  for (const key of allowed) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  // Do not turn telemetry on by dropping an SDK configuration we do not forward.
  if (process.env.OTEL_CONFIG_FILE) {
    env.PI_TELEMETRY = '0';
  }
  const parent = carrier.traceparent;
  if (typeof parent === 'string' && traceparent.test(parent)) {
    env.TRACEPARENT = parent;
    const state = carrier.tracestate;
    if (typeof state === 'string' && tracestate.test(state)) {
      env.TRACESTATE = state;
    }
  }
  return env;
}

function launch(
  task: Task,
  ctx: ExtensionContext,
  signal: AbortSignal,
  onLaunch: () => TraceCarrier,
) {
  signal.throwIfAborted();
  let cwd: string;
  try {
    cwd = realpathSync(ctx.cwd);
    if (!statSync(cwd).isDirectory()) {
      throw new Error();
    }
  } catch {
    throw new Error('Subagent working directory is unavailable.');
  }
  const agent = resolveAgent(task.agent, ctx, cwd);
  const extensionPath = (name: string) =>
    resolveExtension(name, agent.resources);
  const tools = agent.tools.filter((name) => {
    if (
      ['lsp_definition', 'lsp_references', 'lsp_hover', 'lsp_symbols'].includes(
        name,
      )
    ) {
      return agent.trusted && !task.remote && !task.review;
    }
    return name !== 'docs_fetch' || process.env.CONTEXT7_API_KEY?.trim();
  });
  if (task.review && tools.some((name) => !reviewTools.has(name))) {
    throw new Error('Review agents may only use read, grep, find, and ls.');
  }
  const model =
    agent.model ?? (ctx.model && `${ctx.model.provider}/${ctx.model.id}`);
  if (!model) {
    throw new Error('No model selected for the subagent.');
  }
  const thinking =
    agent.thinking ?? (agent.model ? undefined : ctx.thinkingLevel);
  const args = [
    '--mode',
    'json',
    '--print',
    '--no-session',
    '--no-prompt-templates',
    '--no-skills',
    '--no-context-files',
    '--agent-dir',
    agent.agentDir,
    '--model',
    model,
    agent.trusted ? '--approve' : '--no-approve',
  ];
  if (thinking) {
    args.push('--thinking', thinking);
  }
  args.push(
    '--no-extensions',
    '-e',
    extensionPath('analytics'),
    '-e',
    extensionPath('permissions'),
    '-e',
    extensionPath('secretify'),
  );
  if (task.sandbox === 'blocked') {
    throw new Error('Parent sandbox policy unavailable.');
  }
  if (task.sandbox) {
    args.push(
      '-e',
      extensionPath('sandbox'),
      '--sandbox',
      task.sandbox === 'workspace' ? 'readonly' : task.sandbox,
    );
  }
  if (task.approvals && !task.review && !task.remote) {
    args.push('--approvals', task.approvals);
  }
  if (model === 'router/auto' || model === 'router/review') {
    args.push('-e', extensionPath('router'));
  }
  if (tools.some((name) => name.startsWith('lsp_'))) {
    args.push('-e', extensionPath('lsp'));
  }
  if (
    tools.some((name) =>
      ['web_search', 'web_fetch', 'docs_fetch', 'github'].includes(name),
    )
  ) {
    args.push('-e', extensionPath('web'));
  }
  if (tools.includes('git_history')) {
    args.push('-e', resolve(import.meta.dirname, 'history.ts'));
  }
  if (tools.length) {
    args.push('--tools', tools.join(','));
  } else {
    args.push('--no-tools');
  }
  if (!agent.tools.some((name) => name.startsWith('mcp__'))) {
    args.push('--exclude-tools', 'mcp__*');
  }
  for (const skill of agent.skills) {
    args.push('--skill', skill);
  }
  const context = (
    agent.trusted
      ? loadProjectContextFiles({ cwd, agentDir: agent.agentDir })
      : []
  )
    .filter(({ path }) => dirname(path) !== agent.agentDir)
    .map(({ path, content }) => `## ${path}\n\n${content}`);
  const prompt = context.length
    ? `${agent.body}\n\n# Project context\n\n${context.join('\n\n')}`
    : agent.body;
  signal.throwIfAborted();
  const directory = mkdtempSync(join(tmpdir(), 'pi-subagent-'));
  const cleanup = () => rmSync(directory, { recursive: true, force: true });
  try {
    const path = join(directory, 'prompt.md');
    writeFileSync(path, (task.mask ?? redact)(prompt), {
      mode: 0o600,
      flag: 'wx',
    });
    args.push(
      agent.systemPromptMode === 'replace'
        ? '--system-prompt'
        : '--append-system-prompt',
      path,
    );
    const grouped = process.platform !== 'win32';
    const env = childEnvironment(onLaunch(), tools);
    const child = spawn('pi', args, {
      cwd,
      env,
      detached: grouped,
      stdio: 'pipe',
    });
    return { child, cleanup, grouped };
  } catch {
    cleanup();
    throw new Error('Could not launch the Pi child.');
  }
}

function clip(text: string, mask: typeof redact): string {
  const clean = mask(cleanText(text)).trim();
  const bytes = Buffer.from(clean);
  return bytes.length <= outputLimit
    ? clean
    : new TextDecoder().decode(
        bytes.subarray(0, outputLimit - Buffer.byteLength(truncation)),
        {
          stream: true,
        },
      ) + truncation;
}

export function jsonOutput(
  mask: typeof redact,
  recordUsage: (message: unknown, compaction?: boolean) => void,
) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let parts: Array<Buffer> = [];
  let bytes = 0;
  let settled = false;
  let stopReason: unknown;
  let text = '';

  function record(data: unknown) {
    const event = asRecord(data);
    if (typeof event?.type !== 'string') {
      throw new Error();
    }
    if (event.type === 'agent_start') {
      settled = false;
      stopReason = undefined;
      text = '';
    }
    if (event.type === 'agent_settled') {
      settled = event.aborted === false;
    }
    if (event.type === 'compaction_end' && event.aborted === false) {
      recordUsage(asRecord(event.result)?.usage, true);
    }
    if (
      event.type === 'entry_appended' &&
      asRecord(event.entry)?.type === 'usage'
    ) {
      recordUsage(event.entry);
    }
    if (event.type !== 'message_end') {
      return;
    }
    const message = asRecord(event.message);
    if (typeof message?.role !== 'string') {
      throw new Error();
    }
    if (message.role !== 'assistant') {
      return;
    }
    recordUsage(message);
    stopReason = message.stopReason;
    text = '';
    if (stopReason !== 'stop') {
      return;
    }
    if (!Array.isArray(message.content)) {
      throw new Error();
    }
    text = clip(
      message.content
        .flatMap((part: unknown) => {
          const block = asRecord(part);
          if (block?.type !== 'text') {
            return [];
          }
          if (typeof block.text !== 'string') {
            throw new Error();
          }
          return [block.text];
        })
        .join('\n'),
      mask,
    );
  }

  return {
    push(chunk: Buffer) {
      let start = 0;
      while (start < chunk.length) {
        const lf = chunk.indexOf(10, start);
        const part = chunk.subarray(start, lf < 0 ? chunk.length : lf);
        bytes += part.length;
        if (bytes > recordLimit) {
          throw new Error();
        }
        if (part.length) {
          parts.push(part);
        }
        if (lf < 0) {
          break;
        }
        const line = decoder.decode(Buffer.concat(parts, bytes));
        parts = [];
        bytes = 0;
        record(JSON.parse(line));
        start = lf + 1;
      }
    },
    finish() {
      if (bytes) {
        throw new Error('Incomplete Pi JSON output.');
      }
      if (!settled || stopReason !== 'stop' || !text) {
        throw new Error('Pi child did not finish with a final answer.');
      }
      return text;
    },
  };
}

export async function runChild(
  task: Task,
  appendUsage: (message: unknown, agent: string, compaction?: boolean) => void,
  ctx: ExtensionContext,
  signal: AbortSignal,
  onLaunch: () => TraceCarrier,
) {
  const { child, cleanup, grouped } = launch(task, ctx, signal, onLaunch);
  const mask = task.mask ?? redact;
  const output = jsonOutput(mask, (message, compaction) =>
    appendUsage(message, task.agent, compaction),
  );
  let failure: string | undefined;
  let escalation: ReturnType<typeof setTimeout> | undefined;
  const kill = (how: NodeJS.Signals) => {
    if (grouped && child.pid) {
      try {
        process.kill(-child.pid, how);
        return;
      } catch {
        child.kill(how);
      }
    } else {
      child.kill(how);
    }
  };
  const stop = () => {
    if (escalation || !child.pid) {
      return;
    }
    escalation = setTimeout(() => {
      kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
    }, 1000);
    kill('SIGTERM');
  };
  const fail = (message: string) => {
    failure ??= message;
    stop();
  };

  try {
    const closed = new Promise<number | null>((done) => {
      child.once('close', done);
      child.on('error', () => fail('Could not run the Pi child.'));
      child.stdin.on('error', () =>
        fail('Could not send the task to the Pi child.'),
      );
      child.stdout.on('error', () => fail('Could not read Pi child output.'));
      child.stderr.on('error', () =>
        fail('Could not drain Pi child diagnostics.'),
      );
      child.stdout.on('data', (chunk: Buffer) => {
        if (!failure) {
          try {
            output.push(chunk);
          } catch {
            fail('Invalid or oversized Pi JSON output.');
          }
        }
      });
      child.stderr.resume();
    });
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    child.stdin.end(`Task:\n\n${mask(task.task)}`);
    const code = await closed;
    signal.throwIfAborted();
    if (failure || code !== 0) {
      throw new Error(failure ?? 'Pi child exited unsuccessfully.');
    }
    return output.finish();
  } finally {
    clearTimeout(escalation);
    // The group leader can close its pipes before a descendant honors TERM.
    if (escalation && grouped && child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* The group already exited. */
      }
    }
    signal.removeEventListener('abort', stop);
    cleanup();
  }
}
