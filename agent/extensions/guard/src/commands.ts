/* oxlint-disable typescript/prefer-readonly-parameter-types -- GuardState is a mutable holder and the context is pi's */
import type { GuardContext } from './context.ts';
import { truncate } from './format.ts';
import { STATUS_KEY } from './intercept.ts';
import type { GuardState } from './state.ts';

const DEFAULT_LOG_LINES = 20;
const LOG_TARGET_WIDTH = 80;
const MAX_PAUSE_MINUTES = 120;
const MS_PER_MINUTE = 60_000;
const TIME_START = 11;
const TIME_END = 19;
const DECIMAL = 10;

type Subcommand = (
  state: GuardState,
  ctx: GuardContext,
  arg: string | undefined,
) => Promise<void> | void;

function positiveInt(text: string | undefined): number | undefined {
  const parsed = Number.parseInt(text ?? '', DECIMAL);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function summary(state: GuardState, ctx: GuardContext): string {
  const counts = { allow: 0, ask: 0, deny: 0 };
  for (const rule of state.config.rules) {
    counts[rule.action] += 1;
  }
  const files =
    state.loadedFiles.length > 0 ? state.loadedFiles.join(', ') : 'none (defaults only)';
  return [
    `guard: config files: ${files}`,
    `rules: ${String(counts.deny)} deny, ${String(counts.ask)} ask, ${String(counts.allow)} allow`,
    `session approvals: ${String(state.approvals.size)}, blocks this session: ${String(state.blocks)}`,
    state.isPaused()
      ? 'ask prompts are paused'
      : `project trusted: ${String(ctx.isProjectTrusted())}`,
  ].join('\n');
}

function listRules(state: GuardState): string {
  return state.config.rules.map((rule) => `${rule.id}  ${rule.action}  ${rule.source}`).join('\n');
}

function listLog(state: GuardState, arg: string | undefined): string {
  const count = positiveInt(arg) ?? DEFAULT_LOG_LINES;
  const lines = state.log.slice(-count).map((entry) => {
    const time = new Date(entry.timestamp).toISOString().slice(TIME_START, TIME_END);
    const target = truncate(entry.target.replaceAll('\n', ' '), LOG_TARGET_WIDTH);
    return `${time} ${entry.decision} ${entry.tool} [${entry.ruleId}] ${target}`;
  });
  return lines.length > 0 ? lines.join('\n') : 'guard: no decisions this session';
}

/** The minutes to pause for, or undefined after telling the user why not. */
function pauseMinutes(ctx: GuardContext, arg: string | undefined): number | undefined {
  const minutes = positiveInt(arg);
  if (minutes === undefined || minutes > MAX_PAUSE_MINUTES) {
    ctx.ui.notify(`Usage: /guard pause <minutes 1-${String(MAX_PAUSE_MINUTES)}>`, 'error');
    return undefined;
  }
  if (!ctx.hasUI) {
    ctx.ui.notify('guard: pausing needs a UI to confirm', 'error');
    return undefined;
  }
  return minutes;
}

async function confirmPause(ctx: GuardContext, minutes: number): Promise<boolean> {
  const answer = await ctx.ui.select(
    `Guard: pause ask prompts for ${String(minutes)} min? Deny rules (secrets, .git) stay active.`,
    ['Pause', 'Cancel'],
  );
  if (answer !== 'Pause') {
    ctx.ui.notify('guard: pause cancelled', 'info');
  }
  return answer === 'Pause';
}

async function pause(state: GuardState, ctx: GuardContext, arg: string | undefined): Promise<void> {
  const minutes = pauseMinutes(ctx, arg);
  if (minutes !== undefined && (await confirmPause(ctx, minutes))) {
    state.pauseFor(minutes * MS_PER_MINUTE);
    ctx.ui.setStatus(STATUS_KEY, state.statusText());
    ctx.ui.notify(`guard: ask prompts paused for ${String(minutes)} min`, 'warning');
  }
}

function resume(state: GuardState, ctx: GuardContext): void {
  state.resume();
  ctx.ui.setStatus(STATUS_KEY, state.statusText());
  ctx.ui.notify('guard: resumed', 'info');
}

export type GuardCommandRequest = {
  readonly args: string;
  readonly ctx: GuardContext;
  /** Re-read the config files; resolves to the warnings. */
  readonly reload: (ctx: GuardContext) => Promise<readonly string[]>;
};

async function reloadCommand(state: GuardState, request: GuardCommandRequest): Promise<void> {
  const warnings = await request.reload(request.ctx);
  const text =
    warnings.length > 0
      ? 'guard: reloaded with warnings'
      : `guard: reloaded\n${summary(state, request.ctx)}`;
  request.ctx.ui.notify(text, warnings.length > 0 ? 'warning' : 'info');
}

/** Dispatch `/guard <sub> [arg]`. */
export async function runGuardCommand(
  state: GuardState,
  request: GuardCommandRequest,
): Promise<void> {
  const { ctx } = request;
  const [sub = '', arg] = request.args.trim().split(/\s+/u);
  const table: Readonly<Record<string, Subcommand>> = {
    '': (s, c) => {
      c.ui.notify(summary(s, c), 'info');
    },
    rules: (s, c) => {
      c.ui.notify(listRules(s), 'info');
    },
    log: (s, c, a) => {
      c.ui.notify(listLog(s, a), 'info');
    },
    pause,
    resume,
    reload: async (s) => {
      await reloadCommand(s, request);
    },
  };
  const run = Object.hasOwn(table, sub) ? table[sub] : undefined;
  if (run === undefined) {
    ctx.ui.notify(`guard: unknown subcommand "${sub}"`, 'error');
    return;
  }
  await run(state, ctx, arg);
}
