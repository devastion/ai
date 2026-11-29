import { isRecord, isStrings, PLAN_MODE_STATUS_EVENT } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { PlanModeConfig } from './config.ts';
import { planToolNames, SUBMIT_TOOL } from './tools.ts';
import type { GateState } from './tools.ts';

export const STATE_ENTRY = 'plan-mode:state';
export const PLAN_ENTRY = 'plan-mode:plan';
export const STATUS_KEY = 'plan-mode';
export const STATUS_TEXT = '⏸ plan';

export type PlanModeState = { readonly active: boolean; readonly savedTools: readonly string[] };

/** The plan-mode state. */
export type Env = GateState;

export function createEnv(pi: ExtensionAPI, config: PlanModeConfig): Env {
  return { pi, config, mode: { active: false, savedTools: [], blocked: [] } };
}

function parseState(data: unknown): PlanModeState | undefined {
  if (!isRecord(data) || typeof data['active'] !== 'boolean') {
    return undefined;
  }
  const saved = data['savedTools'];
  return { active: data['active'], savedTools: isStrings(saved) ? saved : [] };
}

/** The newest valid `plan-mode:state` entry of the branch; undefined when the branch has none. */
export function latestState(branch: readonly unknown[]): PlanModeState | undefined {
  for (const entry of branch.toReversed()) {
    if (isRecord(entry) && entry['type'] === 'custom' && entry['customType'] === STATE_ENTRY) {
      const state = parseState(entry['data']);
      if (state !== undefined) {
        return state;
      }
    }
  }
  return undefined;
}

/** The newest `plan-mode:plan` entry's data of the branch. */
export function latestPlanEntry(branch: readonly unknown[]): Record<string, unknown> | undefined {
  for (const entry of branch.toReversed()) {
    if (isRecord(entry) && entry['type'] === 'custom' && entry['customType'] === PLAN_ENTRY) {
      return isRecord(entry['data']) ? entry['data'] : undefined;
    }
  }
  return undefined;
}

/** Shows or clears the footer status and tells other extensions. */
export function publish(env: Env, ctx: ExtensionContext): void {
  const { active } = env.mode;
  ctx.ui.setStatus(STATUS_KEY, active ? STATUS_TEXT : undefined);
  env.pi.events.emit(PLAN_MODE_STATUS_EVENT, { active });
}

function registeredNames(pi: ExtensionAPI): Set<string> {
  return new Set(pi.getAllTools().map((tool) => tool.name));
}

function applyOn(env: Env): void {
  env.pi.setActiveTools(planToolNames(env.pi, env.config));
}

/**
 * Back to `savedTools`, plus tools other extensions activated meanwhile that are still registered.
 * `submit_plan` never comes back.
 */
function applyOff(env: Env): void {
  const { pi, mode } = env;
  const registered = registeredNames(pi);
  const plan = new Set(planToolNames(pi, env.config));
  const saved = new Set(mode.savedTools);
  const added = pi.getActiveTools().filter((name) => !plan.has(name) && !saved.has(name));
  const restored = [...mode.savedTools, ...added].filter(
    (name) => name !== SUBMIT_TOOL && registered.has(name),
  );
  pi.setActiveTools([...new Set(restored)]);
}

/** Turns plan mode on: saves the active tools, limits them and records the state. */
export function enter(env: Env, ctx: ExtensionContext): void {
  const { mode, pi } = env;
  if (mode.active) {
    return;
  }
  mode.savedTools = pi.getActiveTools();
  mode.active = true;
  mode.blocked = [];
  applyOn(env);
  pi.appendEntry(STATE_ENTRY, { active: true, savedTools: mode.savedTools });
  publish(env, ctx);
}

/** Turns plan mode off: restores the tools and records the state. */
export function leave(env: Env, ctx: ExtensionContext): void {
  const { mode, pi } = env;
  if (!mode.active) {
    return;
  }
  mode.active = false;
  applyOff(env);
  pi.appendEntry(STATE_ENTRY, { active: false, savedTools: [] });
  mode.savedTools = [];
  publish(env, ctx);
}

/**
 * Makes the real state follow the branch, without writing an entry: on `session_start` and
 * `session_tree`. A branch with no entry, or an inactive one, turns plan mode off.
 */
export function followBranch(env: Env, ctx: ExtensionContext): void {
  const { mode } = env;
  const latest = latestState(ctx.sessionManager.getBranch());
  if (latest?.active === true) {
    mode.active = true;
    mode.savedTools = [...latest.savedTools];
    applyOn(env);
  } else if (mode.active) {
    mode.active = false;
    applyOff(env);
    mode.savedTools = [];
  }
  publish(env, ctx);
}
