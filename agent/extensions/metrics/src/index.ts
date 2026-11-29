/* oxlint-disable import/max-dependencies -- the metrics event channel comes from the shared library */
import { readdir } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { METRICS_EVENT } from '@devastion/pi-lib';
import { agentConfigPath } from '@devastion/pi-lib/config';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { aggregate, filterRecords } from './aggregate.ts';
import { parseStatsArgs, show, sinceFor } from './command.ts';
import { loadConfig } from './config.ts';
import type { LoadedConfig } from './config.ts';
import { formatStats } from './format.ts';
import {
  compactionRecord,
  extRecord,
  runRecord,
  skillRecord,
  subagentEventRecord,
  toolRecord,
  usageRecord,
} from './record.ts';
import type { Meta, MetricsRecord, ToolEnd } from './record.ts';
import { createStore, dayOf, readRecords, realFs } from './store.ts';
import type { Store, StoreFs } from './store.ts';

/** pi-subagents lifecycle channels (payload checked for opensec-pi-subagents 0.20.13). */
export const SUBAGENT_EVENTS = ['subagents:completed', 'subagents:failed'] as const;

const FLUSH_INTERVAL_MS = 5000;

export type Deps = {
  readonly dir: () => string;
  readonly fs: StoreFs;
  readonly now: () => Date;
  readonly loadConfig: () => Promise<LoadedConfig>;
  /** Names of the skills that exist (directory names of every `SKILL.md`). */
  readonly listSkills: () => Promise<string[]>;
  readonly intervalMs: number;
};

export function realDeps(): Deps {
  return {
    dir: () => agentConfigPath('metrics'),
    fs: realFs,
    now: () => new Date(),
    loadConfig: async () => {
      const loaded = await loadConfig();
      return loaded;
    },
    listSkills: async () => {
      try {
        const entries = await readdir(agentConfigPath('skills'), { recursive: true });
        return entries
          .filter((entry) => basename(entry) === 'SKILL.md')
          .map((entry) => basename(dirname(entry)));
      } catch {
        return [];
      }
    },
    intervalMs: FLUSH_INTERVAL_MS,
  };
}

type Run = { startedAt: number; turns: number; toolCalls: number; model: string | undefined };

type State = {
  config: LoadedConfig['config'];
  timer: ReturnType<typeof setInterval> | undefined;
  run: Run | undefined;
  ctx: ExtensionContext | undefined;
  unsubscribe: (() => void) | undefined;
  /** Bumped by every session_start and session_shutdown; a start that sees a change is stale. */
  generation: number;
};

/**
 * Records how the harness is used into local JSONL files and summarises it with `/stats`.
 * No prompt, reply, file content or full command is stored (metrics spec §1, §2).
 */
// oxlint-disable-next-line eslint/max-lines-per-function -- one registration per pi event
export function createMetrics(pi: ExtensionAPI, deps: Deps): void {
  const state: State = {
    config: { enabled: true, retentionDays: 90, recordBashSubcommand: true },
    timer: undefined,
    run: undefined,
    ctx: undefined,
    unsubscribe: undefined,
    generation: 0,
  };
  const store: Store = createStore({
    dir: deps.dir(),
    fs: deps.fs,
    now: deps.now,
    warn: (message) => {
      state.ctx?.ui.notify(message, 'warning');
    },
  });

  function meta(ctx: ExtensionContext): Meta {
    return {
      t: deps.now().toISOString(),
      session: ctx.sessionManager.getSessionId(),
      project: basename(ctx.cwd),
    };
  }

  function push(record: MetricsRecord | undefined): void {
    if (state.config.enabled && record !== undefined) {
      store.add(record);
    }
  }

  function stop(): void {
    if (state.timer !== undefined) {
      clearInterval(state.timer);
      state.timer = undefined;
    }
    state.unsubscribe?.();
    state.unsubscribe = undefined;
  }

  pi.on('session_start', async (_event, ctx) => {
    stop();
    state.generation += 1;
    const { generation } = state;
    state.ctx = ctx;
    state.run = undefined;
    store.resetWarning();
    const loaded = await deps.loadConfig();
    state.config = loaded.config;
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    await store.prune(state.config.retentionDays);
    if (!state.config.enabled || generation !== state.generation) {
      return;
    }
    const unsubscribers = [
      pi.events.on(METRICS_EVENT, (payload) => {
        if (state.ctx !== undefined) {
          push(extRecord(meta(state.ctx), payload));
        }
      }),
      ...SUBAGENT_EVENTS.map((channel) =>
        pi.events.on(channel, (payload) => {
          if (state.ctx !== undefined) {
            push(subagentEventRecord(meta(state.ctx), payload));
          }
        }),
      ),
    ];
    state.unsubscribe = () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
    };
    state.timer = setInterval(() => {
      void store.flush();
    }, deps.intervalMs);
    state.timer.unref();
  });

  pi.on('session_shutdown', async () => {
    state.generation += 1;
    stop();
    await store.flush();
  });

  pi.on('agent_start', () => {
    // A retry starts the agent again inside the same run: keep accumulating.
    state.run ??= { startedAt: deps.now().getTime(), turns: 0, toolCalls: 0, model: undefined };
  });

  pi.on('turn_end', () => {
    if (state.run !== undefined) {
      state.run.turns += 1;
    }
  });

  pi.on('message_end', (event, ctx) => {
    const record = usageRecord(meta(ctx), event.message);
    if (record !== undefined && state.run !== undefined && typeof record['model'] === 'string') {
      state.run.model = record['model'];
    }
    push(record);
  });

  const args = new Map<string, unknown>();
  pi.on('tool_execution_end', (event, ctx) => {
    const m = meta(ctx);
    const end: ToolEnd = {
      toolName: event.toolName,
      // The start event holds the arguments; `tool_execution_end` does not carry them.
      args: args.get(event.toolCallId),
      result: event.result,
      isError: event.isError,
      durationMs: event.durationMs,
    };
    args.delete(event.toolCallId);
    if (state.run !== undefined) {
      state.run.toolCalls += 1;
    }
    push(toolRecord(m, end, state.config));
    push(skillRecord(m, end));
  });
  pi.on('tool_execution_start', (event) => {
    args.set(event.toolCallId, event.args);
  });

  pi.on('agent_settled', (event, ctx) => {
    const { run } = state;
    state.run = undefined;
    if (run === undefined) {
      return;
    }
    push(
      runRecord(meta(ctx), {
        durationMs: deps.now().getTime() - run.startedAt,
        turns: run.turns,
        aborted: event.aborted,
        model: run.model,
        toolCalls: run.toolCalls,
      }),
    );
  });

  pi.on('session_compact', (event, ctx) => {
    push(compactionRecord(meta(ctx), event.reason, true));
  });
  pi.on('session_compact_failed', (event, ctx) => {
    push(compactionRecord(meta(ctx), event.reason, false));
  });

  async function stats(argText: string, ctx: ExtensionContext): Promise<void> {
    const parsed = parseStatsArgs(argText, basename(ctx.cwd));
    if (parsed === 'export') {
      show(ctx, deps.dir(), 'info');
      return;
    }
    const { range, project, unknownRange } = parsed;
    if (unknownRange !== undefined) {
      show(ctx, `/stats: unknown range "${unknownRange}"; using week`, 'warning');
    }
    const since = sinceFor(range, deps.now());
    const session = range === 'session' ? ctx.sessionManager.getSessionId() : undefined;

    await store.flush();
    const records: MetricsRecord[] = [];
    const sinceDay = since === undefined ? '0000-00-00' : dayOf(since);
    for await (const record of readRecords(deps.dir(), sinceDay, deps.fs)) {
      records.push(record);
    }
    const selected = filterRecords(records, { since, session, project });
    const result = aggregate(selected, await deps.listSkills());
    show(ctx, formatStats(result, `Stats: ${range}, ${project ?? 'all projects'}`), 'info');
  }

  pi.registerCommand('stats', {
    description: 'Usage summary: /stats [today|week|month|session] [project|all] · /stats export',
    handler: async (argText, ctx) => {
      await stats(argText, ctx);
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads the default export of the entry
export default function metrics(pi: ExtensionAPI): void {
  createMetrics(pi, realDeps());
}
