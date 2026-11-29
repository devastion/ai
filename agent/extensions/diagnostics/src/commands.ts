import { join, resolve } from 'node:path';

import { completeSubcommands } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Engine } from './engine.ts';
import { formatBlocks } from './format.ts';
import type { Block } from './format.ts';
import { limitsFor, statusBlock } from './report.ts';
import { findRoot } from './roots.ts';
import type { Run } from './scheduler.ts';
import { isEnabled, updateStatus } from './state.ts';
import type { RunResult, Target } from './state.ts';

const SUBCOMMANDS = [
  { value: 'on', description: 'Enable diagnostics' },
  { value: 'off', description: 'Disable diagnostics' },
  { value: 'checkers', description: 'List the checkers' },
] as const;

type Job = { readonly target: Target; readonly run: Run<RunResult> };

/** Queues one run per whole-project checker, used when nothing was changed yet. */
function projectJobs(engine: Engine, ctx: ExtensionContext): Job[] {
  const jobs: Job[] = [];
  const { state, deps } = engine;
  for (const spec of state.checkers.filter(
    (s) => s.scope === 'project' && !state.disabled.has(s.id),
  )) {
    const root = findRoot(join(ctx.cwd, '.'), spec.rootMarkers, ctx.cwd, deps.rootFs, spec.accept);
    const binPath = root === undefined ? undefined : engine.binFor(spec, root, ctx);
    if (root !== undefined && binPath !== undefined) {
      const target = { spec, root, binPath, cwd: ctx.cwd };
      jobs.push({ target, run: engine.queue(target, '', ctx.signal) });
    }
  }
  return jobs;
}

/** Queues one run per checker and changed file. */
function changedJobs(engine: Engine, ctx: ExtensionContext): Job[] {
  const jobs: Job[] = [];
  for (const rel of engine.state.changed) {
    for (const target of engine.plan(resolve(ctx.cwd, rel), ctx)) {
      jobs.push({ target, run: engine.queue(target, rel, ctx.signal) });
    }
  }
  return jobs;
}

async function runNow(engine: Engine, ctx: ExtensionContext): Promise<string> {
  const jobs = engine.state.changed.size > 0 ? changedJobs(engine, ctx) : projectJobs(engine, ctx);
  const blocks: Block[] = [];
  const done = new Set<Run<RunResult>>();
  for (const { target, run } of jobs) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- all runs are already queued; this only collects them
    const result = await run.promise;
    if (!done.has(run)) {
      done.add(run);
      blocks.push(
        statusBlock(target.spec, result.outcome) ?? {
          kind: 'scope',
          checker: target.spec.id,
          scope: 'all',
          diagnostics: result.diagnostics,
        },
      );
    }
  }
  return formatBlocks(blocks, limitsFor(engine.state.config));
}

function listCheckers(engine: Engine): string {
  const { state } = engine;
  if (state.checkers.length === 0) {
    return 'diagnostics: no checkers configured';
  }
  return state.checkers
    .map((spec) => {
      const roots = [...(state.seen.get(spec.id) ?? new Map<string, string>()).entries()];
      const status = state.disabled.has(spec.id) ? 'disabled (binary not found)' : 'enabled';
      const where =
        roots.length === 0 ? 'no roots seen' : roots.map(([r, bin]) => `${r} (${bin})`).join(', ');
      return `${spec.id}: ${status}; ${where}`;
    })
    .join('\n');
}

async function runAndNotify(engine: Engine, ctx: ExtensionContext): Promise<void> {
  const { state } = engine;
  if (state.ssh || !isEnabled(state)) {
    ctx.ui.notify('diagnostics is off', 'info');
    return;
  }
  const text = await runNow(engine, ctx);
  ctx.ui.notify(text === '' ? 'diagnostics: clean' : text, 'info');
}

async function handleCommand(engine: Engine, args: string, ctx: ExtensionContext): Promise<void> {
  const { state } = engine;
  state.ctx = ctx;
  const sub = args.trim();
  if (sub === 'off' || sub === 'on') {
    state.userOff = sub === 'off';
    updateStatus(state);
    ctx.ui.notify(`diagnostics ${sub} for this session`, 'info');
  } else if (sub === 'checkers') {
    ctx.ui.notify(listCheckers(engine), 'info');
  } else if (sub === '') {
    await runAndNotify(engine, ctx);
  } else {
    ctx.ui.notify('usage: /diagnostics [on|off|checkers]', 'warning');
  }
}

export function registerDiagnosticsCommand(pi: ExtensionAPI, engine: Engine): void {
  pi.registerCommand('diagnostics', {
    description: 'Run the checkers on the changed files; subcommands: on, off, checkers',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await handleCommand(engine, args, ctx);
    },
  });
}
