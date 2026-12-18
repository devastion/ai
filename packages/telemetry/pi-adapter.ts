import { drainSubagents } from '@devastion/shared/events';
import type {
  AgentActivityOutcome,
  ExtensionAPI,
} from '@earendil-works/pi-coding-agent';
import { ROOT_CONTEXT } from '@opentelemetry/api';
import type { Context } from '@opentelemetry/api';

import { startModel } from './model.ts';
import { observeSubagents } from './subagents.ts';
import { observe, outcomeKey } from './tracing.ts';
import type { Activity, Outcome, Telemetry } from './tracing.ts';
import {
  failureCategory,
  observedCost,
  observedTokens,
  safeName,
} from './usage.ts';
import type { Cost, CostSource } from './usage.ts';

const maxToolCalls = 256;

function activityOutcome(value: AgentActivityOutcome): Outcome {
  if (value === 'completed') {
    return 'ok';
  }
  return value === 'aborted' ? 'cancelled' : 'error';
}

export function attachPiTelemetry(
  pi: Pick<ExtensionAPI, 'on' | 'events'>,
  telemetry: Telemetry,
  parent: Context = ROOT_CONTEXT,
) {
  const tools = new Map<string, Activity | undefined>();
  const costs = new Map<CostSource, number>();
  let task: Activity | undefined;
  let run: Activity | undefined;
  let turn: Activity | undefined;
  let turnIndex: number | undefined;
  let model: ReturnType<typeof startModel>;
  let modelFinishedAt: number | undefined;
  let assembly: Activity | undefined;
  let compaction: Activity | undefined;
  let runOutcome: Outcome = 'incomplete';
  let taskOutcome: Outcome = 'incomplete';
  let detached = false;

  function addCost(cost: Cost | undefined) {
    if (task && cost) {
      costs.set(cost.source, (costs.get(cost.source) ?? 0) + cost.value);
    }
  }

  function finishTool(
    activity: Activity,
    outcome: Outcome,
    durationMs?: number,
    details?: { failureCategory: string },
  ) {
    activity.end(
      outcome,
      () => {
        const attributes = { [outcomeKey]: outcome };
        telemetry.metrics.toolCalls.add(1, attributes, activity.context);
        if (durationMs !== undefined) {
          telemetry.metrics.toolDuration.record(
            durationMs / 1000,
            attributes,
            activity.context,
          );
        }
      },
      undefined,
      undefined,
      details,
    );
  }

  function closeTurn(outcome: Outcome = 'incomplete') {
    const unfinished = outcome === 'cancelled' ? outcome : 'incomplete';
    assembly?.end(unfinished);
    assembly = undefined;
    model?.end(unfinished, modelFinishedAt);
    model = undefined;
    modelFinishedAt = undefined;
    for (const tool of tools.values()) {
      if (tool) {
        finishTool(tool, unfinished);
      }
    }
    tools.clear();
    turn?.end(outcome);
    turn = undefined;
    turnIndex = undefined;
  }

  function closeRun(outcome: Outcome) {
    closeTurn(outcome === 'cancelled' ? outcome : 'incomplete');
    run?.end(outcome);
    run = undefined;
  }

  function closeTask(outcome: Outcome) {
    compaction?.end('incomplete');
    compaction = undefined;
    closeRun(outcome === 'cancelled' ? outcome : 'incomplete');
    const active = task;
    task = undefined;
    active?.end(outcome, (seconds) => {
      const attributes = { [outcomeKey]: outcome };
      if (outcome !== 'incomplete') {
        telemetry.metrics.taskCompleted.add(1, attributes, active.context);
      }
      telemetry.metrics.taskDuration.record(
        seconds,
        attributes,
        active.context,
      );
      for (const [source, cost] of costs) {
        if (Number.isFinite(cost)) {
          telemetry.metrics.taskCost.record(
            cost,
            { ...attributes, 'pi.cost.source': source },
            active.context,
          );
        }
      }
    });
    costs.clear();
  }

  const unsubscribers = [
    observeSubagents(
      pi,
      telemetry,
      (toolCallId) =>
        (toolCallId ? tools.get(toolCallId)?.context : undefined) ??
        task?.context ??
        parent,
    ),
    pi.on('agent_start', () => {
      observe(() => {
        closeRun('incomplete');
        task ??= telemetry.start('harness.task', parent);
        run = telemetry.start('pi.agent.run', task?.context ?? parent);
        runOutcome = 'incomplete';
      });
    }),
    pi.on('agent_end', () => {
      observe(() => {
        if (run) {
          taskOutcome = runOutcome;
          closeRun(runOutcome);
        }
      });
    }),
    pi.on('agent_before_settle', (event) => {
      taskOutcome = activityOutcome(event.outcome);
    }),
    pi.on('agent_settled', (event) => {
      observe(() => closeTask(event.aborted ? 'cancelled' : taskOutcome));
    }),
    pi.on('turn_start', (event) => {
      observe(() => {
        if (run && turnIndex !== event.turnIndex) {
          closeTurn();
          turn = telemetry.start('pi.agent.turn', run.context);
          turnIndex = event.turnIndex;
        }
      });
    }),
    pi.on('turn_end', (event) => {
      observe(() => {
        if (turn && turnIndex === event.turnIndex) {
          if (event.message.role === 'assistant') {
            model ??= startModel(telemetry, undefined, turn.context);
            model?.end(event.message, modelFinishedAt, addCost);
            model = undefined;
          }
          runOutcome = activityOutcome(event.outcome);
          closeTurn(runOutcome);
        }
      });
    }),
    pi.on('context', () => {
      if (turn && modelFinishedAt === undefined) {
        assembly ??= telemetry.start(
          'harness.context.assemble',
          task?.context ?? turn.context,
        );
      }
    }),
    pi.on('context_with_system', (_event, ctx) => {
      observe(() => {
        assembly?.end();
        assembly = undefined;
        if (turn && modelFinishedAt === undefined) {
          model ??= startModel(telemetry, ctx.model?.id, turn.context);
        }
      });
    }),
    pi.on('message_end', (event) => {
      if (turn && event.message.role === 'assistant') {
        modelFinishedAt ??= performance.now();
        model?.finishLocal(event.message, modelFinishedAt);
      }
    }),
    pi.on('tool_execution_start', (event) => {
      observe(() => {
        if (turn && !tools.has(event.toolCallId) && tools.size < maxToolCalls) {
          const parentTool = event.parentToolCallId
            ? tools.get(event.parentToolCallId)
            : undefined;
          tools.set(
            event.toolCallId,
            telemetry.start(
              'pi.tool.execute',
              parentTool?.context ?? turn.context,
              {
                attributes: {
                  'gen_ai.operation.name': 'execute_tool',
                  'gen_ai.tool.name': safeName(event.toolName),
                },
              },
            ),
          );
        }
      });
    }),
    pi.on('tool_execution_end', (event, ctx) => {
      observe(() => {
        const activity = tools.get(event.toolCallId);
        if (!activity) {
          return;
        }
        tools.set(event.toolCallId, undefined);
        let outcome: Outcome = 'ok';
        if (event.isError) {
          outcome = event.durationMs === undefined ? 'not_executed' : 'error';
          if (ctx.signal?.aborted) {
            outcome = 'cancelled';
          }
        }
        finishTool(
          activity,
          outcome,
          event.durationMs,
          event.isError && outcome === 'error'
            ? { failureCategory: failureCategory(event.toolName, event.result) }
            : undefined,
        );
      });
    }),
    pi.on('session_before_compact', (event) => {
      compaction?.end('incomplete');
      compaction = telemetry.start(
        'pi.session.compact',
        task?.context ?? parent,
        {
          attributes: { 'pi.compaction.reason': event.reason },
        },
      );
    }),
    pi.on('session_compact', (event) => {
      observe(() => {
        const { usage } = event.compactionEntry;
        const cost = usage && observedCost(usage);
        if (cost) {
          addCost(cost);
        }
        compaction?.end(
          'ok',
          undefined,
          undefined,
          usage && observedTokens(usage),
          { cost: cost?.value, source: cost?.source },
        );
        compaction = undefined;
      });
    }),
    pi.on('session_compact_failed', (event) => {
      compaction?.end(event.aborted ? 'cancelled' : 'error');
      compaction = undefined;
    }),
    pi.on('session_shutdown', async () => {
      await drainSubagents(pi.events);
      detach();
    }),
  ];

  function detach() {
    if (detached) {
      return;
    }
    detached = true;
    for (const unsubscribe of unsubscribers) {
      observe(unsubscribe);
    }
    observe(() => closeTask('incomplete'));
  }
  return detach;
}
