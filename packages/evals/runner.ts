import type { SessionInput } from './agent.ts';
import { concurrency, sessionLimits } from './config.ts';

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
