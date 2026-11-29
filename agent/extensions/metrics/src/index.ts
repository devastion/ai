import { readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { aggregate, filterRecords } from './aggregate.ts';
import type { Range } from './aggregate.ts';
import { loadConfig } from './config.ts';
import type { LoadedConfig } from './config.ts';
import { formatStats } from './format.ts';
import {
  compactionRecord,
  extRecord,
  runRecord,
  skillRecord,
  subagentRecord,
  toolRecord,
  usageRecord,
} from './record.ts';
import type { Meta, MetricsRecord, ToolEnd } from './record.ts';
import { createStore, dayOf, readRecords, realFs } from './store.ts';
import type { Store, StoreFs } from './store.ts';

/** Channel other extensions emit on (metrics spec §4). */
export const METRICS_EVENT = 'metrics/event/v1';

const FLUSH_INTERVAL_MS = 5000;
const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const RANGES = new Set<string>(['today', 'week', 'month', 'session']);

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
    dir: () => join(getAgentDir(), 'metrics'),
    fs: realFs,
    now: () => new Date(),
    loadConfig: async () => {
      const loaded = await loadConfig();
      return loaded;
    },
    listSkills: async () => {
      try {
        const entries = await readdir(join(getAgentDir(), 'skills'), { recursive: true });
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
};

function isRange(value: string): value is Range {
  return RANGES.has(value);
}

function sinceFor(range: Range, now: Date): Date | undefined {
  switch (range) {
    case 'today': {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    case 'week': {
      return new Date(now.getTime() - WEEK_DAYS * DAY_MS);
    }
    case 'month': {
      return new Date(now.getTime() - MONTH_DAYS * DAY_MS);
    }
    case 'session': {
      return undefined;
    }
    default: {
      return undefined;
    }
  }
}

/** `/stats [range] [project]`, or `export`. `project` is `undefined` for `all`. */
function parseStatsArgs(
  argText: string,
  currentProject: string,
): 'export' | { range: Range; project: string | undefined } {
  const words = argText.split(/\s+/u).filter((word) => word !== '');
  const [first, second] = words;
  if (first === 'export') {
    return 'export';
  }
  const hasRange = first !== undefined && isRange(first);
  const projectWord = hasRange ? second : first;
  return {
    range: hasRange ? first : 'week',
    project: projectWord === 'all' ? undefined : (projectWord ?? currentProject),
  };
}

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
    state.ctx = ctx;
    state.run = undefined;
    store.resetWarning();
    const loaded = await deps.loadConfig();
    state.config = loaded.config;
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    if (!state.config.enabled) {
      return;
    }
    await store.prune(state.config.retentionDays);
    state.unsubscribe = pi.events.on(METRICS_EVENT, (payload) => {
      if (state.ctx !== undefined) {
        push(extRecord(meta(state.ctx), payload));
      }
    });
    state.timer = setInterval(() => {
      void store.flush();
    }, deps.intervalMs);
    state.timer.unref();
  });

  pi.on('session_shutdown', async () => {
    stop();
    await store.flush();
  });

  pi.on('agent_start', () => {
    state.run = { startedAt: deps.now().getTime(), turns: 0, toolCalls: 0, model: undefined };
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
    push(subagentRecord(m, end));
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
      ctx.ui.notify(deps.dir(), 'info');
      return;
    }
    const { range, project } = parsed;
    const since = sinceFor(range, deps.now());
    const session = range === 'session' ? ctx.sessionManager.getSessionId() : undefined;

    await store.flush();
    const records: MetricsRecord[] = [];
    const sinceDay = since === undefined ? '0000-00-00' : dayOf(since);
    for await (const record of readRecords(deps.dir(), sinceDay)) {
      records.push(record);
    }
    const selected = filterRecords(records, { since, session, project });
    const result = aggregate(selected, await deps.listSkills());
    ctx.ui.notify(formatStats(result, `Stats: ${range}, ${project ?? 'all projects'}`), 'info');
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
