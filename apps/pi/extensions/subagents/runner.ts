import { randomUUID } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';

import type { DispatchStart, DispatchEnd } from '@devastion/shared/events';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import {
  isSshRouted,
  sandboxMode,
  subagentFinished,
  subagentStarted,
} from '../../lib/events.ts';
import type { SubagentOutcome, SubagentResult } from '../../lib/events.ts';
import { yoloGrant } from '../../lib/permissions.ts';
import { sessionMask } from '../../lib/secrets.ts';
import { validAgentName } from '../../lib/subagent-agents.ts';
import { addUsage, recordChildUsage } from '../../lib/usage.ts';
import type { UsageTotals } from '../../lib/usage.ts';
import type { Task } from './child.ts';
import { runChild } from './child.ts';

export const maxTasks = 8;
export const maxTaskBytes = 64 * 1024;
const parallelism = 4;
const deadlineMs = 10 * 60 * 1000;
const handoff = '{previous}';

type Mode = 'single' | 'parallel' | 'chain';

export function errorText(error: unknown): string {
  return error instanceof Error
    ? stripVTControlCharacters(error.message)
        .replaceAll(/\p{Cc}/gu, ' ')
        .slice(0, 512)
    : 'Subagent run failed.';
}

function render(task: string, previous: string): string {
  const parts = task.split(handoff);
  const size =
    Buffer.byteLength(task) +
    (parts.length - 1) * (Buffer.byteLength(previous) - handoff.length);
  if (size > maxTaskBytes) {
    throw new Error('Chain task exceeds the 64 KiB limit after substitution.');
  }
  const rendered = parts.join(previous);
  if (!rendered.trim()) {
    throw new Error('Chain task is blank after substitution.');
  }
  return rendered;
}

async function run(
  mode: Mode,
  tasks: Array<Task>,
  ctx: ExtensionContext,
  invocation: {
    signal: AbortSignal;
    appendUsage: Pick<ExtensionAPI, 'appendUsage'>;
    events: ExtensionAPI['events'];
    toolCallId?: string;
  },
) {
  const { signal, events, toolCallId, appendUsage } = invocation;
  const sandbox = sandboxMode(events);
  // 'full' becomes 'all' because the child keeps the sandbox it inherited.
  // The child's deadline is the earlier of the parent's grant and this run's.
  const grant = yoloGrant(events);
  const approvals =
    grant.mode === 'off'
      ? undefined
      : `${grant.mode === 'full' ? 'all' : grant.mode}@${Math.min(
          grant.until ?? Number.POSITIVE_INFINITY,
          Date.now() + deadlineMs,
        )}`;
  const results: Array<SubagentResult> = [];
  async function execute(
    task: Task,
    previous?: string,
  ): Promise<SubagentResult> {
    let id: string | undefined;
    let outcome: SubagentOutcome = 'ok';
    let usage: UsageTotals | undefined;
    try {
      const input =
        previous === undefined
          ? task
          : { ...task, task: render(task.task, previous) };
      const text = await runChild(
        {
          ...input,
          remote: isSshRouted(events),
          sandbox,
          approvals,
          mask: sessionMask(events).mask,
        },
        (message, agent, compaction) => {
          usage = addUsage(
            usage,
            recordChildUsage(appendUsage, agent, message, compaction),
          );
        },
        ctx,
        signal,
        () => {
          id = randomUUID();
          // Telemetry fills the carrier with the dispatch span's trace context.
          const carrier: Record<string, unknown> = {};
          events.emit(subagentStarted, {
            id,
            toolCallId,
            name: task.agent,
            carrier,
          } satisfies DispatchStart);
          return carrier;
        },
      );
      return { agent: task.agent, status: 'ok', text };
    } catch (error) {
      outcome =
        signal.aborted && signal.reason !== 'timeout' ? 'cancelled' : 'error';
      return { agent: task.agent, status: 'error', error: errorText(error) };
    } finally {
      if (id) {
        events.emit(subagentFinished, {
          id,
          outcome,
          usage,
        } satisfies DispatchEnd);
      }
    }
  }

  if (mode === 'chain') {
    let previous = '';
    for (const task of tasks) {
      if (signal.aborted) {
        break;
      }
      const result = await execute(task, previous);
      results.push(result);
      if (result.status === 'error') {
        break;
      }
      previous = result.text;
    }
  } else {
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(tasks.length, parallelism) }, async () => {
        while (!signal.aborted) {
          const index = next++;
          const task = tasks[index];
          if (!task) {
            return;
          }
          results[index] = await execute(task);
        }
      }),
    );
  }
  if (signal.aborted) {
    throw new Error(
      signal.reason === 'timeout'
        ? 'Subagent run timed out.'
        : 'Subagent run cancelled.',
    );
  }
  return results;
}

export function createRunner(
  events: ExtensionAPI['events'],
  appendUsage: Pick<ExtensionAPI, 'appendUsage'>,
) {
  let draining: Promise<void> | undefined;
  let active:
    | { done: Promise<Array<SubagentResult>>; cancel: () => void }
    | undefined;
  return {
    start(
      mode: Mode,
      tasks: Array<Task>,
      ctx: ExtensionContext,
      caller?: AbortSignal,
      toolCallId?: string,
    ) {
      if (draining) {
        throw new Error('Subagent runner is shutting down.');
      }
      if (active) {
        throw new Error('A subagent invocation is already active.');
      }
      if (
        !tasks.length ||
        tasks.length > maxTasks ||
        (mode === 'single' && tasks.length !== 1)
      ) {
        throw new Error('Provide one to eight tasks in the selected mode.');
      }
      if (
        tasks.some(
          ({ agent, task }) =>
            !validAgentName(agent) ||
            !task.trim() ||
            Buffer.byteLength(task) > maxTaskBytes,
        )
      ) {
        throw new Error(
          'Each task needs a valid agent name and a nonblank brief of at most 64 KiB.',
        );
      }
      const controller = new AbortController();
      const signal = caller
        ? AbortSignal.any([controller.signal, caller])
        : controller.signal;
      const timer = setTimeout(() => controller.abort('timeout'), deadlineMs);
      const cancel = () => controller.abort('cancelled');
      const done = Promise.resolve()
        .then(() =>
          run(mode, tasks, ctx, { signal, events, toolCallId, appendUsage }),
        )
        .finally(() => {
          clearTimeout(timer);
          active = undefined;
        });
      active = { done, cancel };
      return active;
    },
    shutdown() {
      draining ??=
        active?.done.then(
          () => {},
          () => {},
        ) ?? Promise.resolve();
      active?.cancel();
      return draining;
    },
  };
}
