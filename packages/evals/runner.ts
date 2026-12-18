import { performance } from 'node:perf_hooks';

import { withSpanAsync } from '@devastion/telemetry';
import { ModelRuntime } from '@earendil-works/pi-coding-agent';

import { concurrency, sessionLimits } from './config.ts';
import { isolatedSession } from './pi.ts';
import type { EvalTelemetry, Model, SessionInput, Workspace } from './pi.ts';

export const limits = sessionLimits();

export const notStarted = 'Cancelled before execution';

export function started(outcome: Outcome): boolean {
  return !(outcome.status === 'cancelled' && outcome.error === notStarted);
}
export type Role = 'solver' | 'grader' | 'optimizer';
export type Plan = { solver: number; grader: number; optimizer: number };
export type Outcome = {
  durationMs: number;
  cost?: number;
  tokens?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  reads: Array<string>;
} & (
  | { status: 'ok'; answer: string }
  | { status: 'cancelled' | 'timeout' | 'error'; error: string }
);

export type RunPrompt = (
  role: Role,
  prompt: string,
  input: SessionInput,
) => Promise<Outcome>;

export async function connect(
  identifier: string,
  workspace: Workspace,
  signal: AbortSignal,
) {
  const separator = identifier.indexOf('/');
  const provider = identifier.slice(0, separator);
  const id = identifier.slice(separator + 1);
  const runtime = await ModelRuntime.create({
    authPath: `${workspace.agentDir}/auth.json`,
    modelsPath: null,
    refreshOnCreate: false,
  });
  const model = runtime.getPhysicalModel(provider, id);
  if (!model) {
    throw new Error(`Unknown built-in model: ${identifier}`);
  }
  const authSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(limits.timeoutMs),
  ]);
  if (provider === 'amazon-bedrock') {
    const token = process.env.AWS_BEARER_TOKEN_BEDROCK;
    if (!token?.trim() || process.env.AWS_BEDROCK_SKIP_AUTH === '1') {
      throw new Error(
        'Set AWS_BEARER_TOKEN_BEDROCK and leave AWS_BEDROCK_SKIP_AUTH unset. Skill evals do not use ambient AWS credentials.',
      );
    }
    await runtime.setRuntimeApiKey(provider, token, { signal: authSignal });
    return { runtime, model };
  }
  const auth = await runtime.getProvider(provider)?.auth.apiKey?.resolve({
    ctx: {
      env: (name) => Promise.resolve(process.env[name]),
      fileExists: () => Promise.resolve(false),
    },
    signal: authSignal,
  });
  if (
    !auth?.auth.apiKey ||
    !auth.source ||
    !/^[A-Z][A-Z_0-9]+$/.test(auth.source) ||
    !process.env[auth.source]
  ) {
    throw new Error(
      `Set the documented API-key environment variable for ${provider} (for example OPENAI_API_KEY, ANTHROPIC_API_KEY or GEMINI_API_KEY). This command does not use Pi logins, stored credentials or ambient credential files.`,
    );
  }
  await runtime.setRuntimeApiKey(provider, auth.auth.apiKey, {
    signal: authSignal,
  });
  return { runtime, model };
}

export function planLine(model: string, plan: Plan): string {
  const { solver, grader, optimizer } = plan;
  return `Model (all roles): ${model}\nConcurrency: ${concurrency()} sessions\nSession budget: ${solver} solver, ${grader} grader, ${optimizer} optimizer; up to ${solver * limits.solverTurns + grader + optimizer} model turns\n`;
}

export function limiter(size: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return {
    get active() {
      return active;
    },
    async run<T>(task: () => Promise<T>): Promise<T> {
      if (active < size) {
        active++;
      } else {
        const { promise, resolve } = Promise.withResolvers<void>();
        queue.push(resolve);
        await promise;
      }
      try {
        return await task();
      } finally {
        const waiting = queue.shift();
        if (waiting) {
          waiting();
        } else {
          active--;
        }
      }
    },
  };
}

export function watchInterrupt() {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return {
    signal: controller.signal,
    close() {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    },
  };
}

export function promptRunner(
  workspace: Workspace,
  runtime: ModelRuntime,
  model: Model,
  stop: AbortSignal,
  plan: Plan,
  tracing?: EvalTelemetry,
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
    let active: Awaited<ReturnType<typeof isolatedSession>> | undefined;
    let startedCalls = 0;
    const maxCalls = role === 'solver' ? limits.solverTurns : 1;
    const evidence = () => {
      const stats = active?.session.getSessionStats();
      return {
        durationMs: Math.round(performance.now() - started),
        tokens: stats?.tokens,
        cost: stats?.cost,
        reads: active ? [...active.reads] : [],
      };
    };
    const { promise: interrupted, reject } = Promise.withResolvers<never>();
    const abort = () => reject(signal.reason);
    try {
      signal.throwIfAborted();
      signal.addEventListener('abort', abort, { once: true });
      const initializing = withSpanAsync(
        tracing?.telemetry,
        'harness.context.assemble',
        () => isolatedSession(workspace, runtime, model, input, tracing),
        { parent: tracing?.parent, signal },
      );
      try {
        active = await Promise.race([initializing, interrupted]);
      } catch (error) {
        // Pi initialization is not abortable. Dispose any late session without prompting it.
        void initializing
          .then((late) => {
            late.closeTelemetry?.();
            late.session.dispose();
          })
          .catch(() => {});
        throw error;
      }
      signal.throwIfAborted();
      const { session } = active;
      session.agent.streamFunction = (requestModel, context, options) => {
        signal.throwIfAborted();
        if (++startedCalls > maxCalls) {
          throw new Error('Eval turn limit reached');
        }
        return runtime.streamSimple(requestModel, context, {
          ...options,
          signal: AbortSignal.any(
            options?.signal ? [signal, options.signal] : [signal],
          ),
          maxTokens: limits.outputTokens,

          maxRetries: limits.maxRetries,
          timeoutMs: limits.timeoutMs,
        });
      };
      signal.throwIfAborted();
      await Promise.race([
        session.prompt(prompt, { expandPromptTemplates: false }),
        interrupted,
      ]);
      signal.throwIfAborted();
      const final = session.messages.findLast(
        (message) => message.role === 'assistant',
      );
      if (final?.stopReason === 'length') {
        return {
          status: 'error',
          error: 'Model output token limit reached',
          ...evidence(),
        };
      }
      if (final?.stopReason !== 'stop') {
        throw new Error('No completed assistant response');
      }
      return {
        status: 'ok',
        answer: session.getLastAssistantText() ?? '',
        ...evidence(),
      };
    } catch {
      if (stop.aborted) {
        return { status: 'cancelled', error: 'Interrupted', ...evidence() };
      }
      if (timeout.aborted) {
        return {
          status: 'timeout',
          error: 'Eval session deadline exceeded',
          ...evidence(),
        };
      }
      if (!active) {
        return {
          status: 'error',
          error: 'Could not initialize eval session',
          ...evidence(),
        };
      }
      return {
        status: 'error',
        error:
          startedCalls > maxCalls
            ? 'Eval turn limit reached'
            : 'Model session failed; check model availability, provider credentials and quota',
        ...evidence(),
      };
    } finally {
      signal.removeEventListener('abort', abort);
      active?.closeTelemetry?.();
      active?.session.dispose();
    }
  };
}
