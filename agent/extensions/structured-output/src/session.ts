import { join, resolve } from 'node:path';

import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Env } from './env.ts';
import { report } from './report.ts';
import { loadSchemas, resolveSchema } from './schemas.ts';
import type { SchemaEntry } from './schemas.ts';
import { writeResult } from './settle.ts';
import { beginRun, ENTRY_TYPE, selectedFromBranch, TOOL_NAME } from './state.ts';
import { registerTool } from './tool.ts';

export function setToolActive(pi: ExtensionAPI, active: boolean): void {
  const rest = pi.getActiveTools().filter((name) => name !== TOOL_NAME);
  pi.setActiveTools(active ? [...rest, TOOL_NAME] : rest);
}

/** Applies the selection to the active set, except while a user run is open: that run keeps its state. */
function syncActive(env: Env, active: boolean): void {
  if (env.session.run.entry === undefined) {
    setToolActive(env.pi, active);
  }
}

/** Makes `entry` (or nothing) the schema of this session; does not write an entry. */
function applySelection(env: Env, entry?: SchemaEntry): void {
  const { session } = env;
  // While a user run is open, `execute` validates against the run's schema and the attempt limit
  // holds: keep the tool and its active state, and let `before_agent_start` / `agent_settled`
  // re-register and sync from `session.selected`.
  if (entry !== undefined && session.run.entry === undefined) {
    registerTool(env, entry);
  }
  session.selected = entry;
  if (entry !== undefined) {
    session.warned = undefined;
  }
  syncActive(env, entry !== undefined);
}

/** Records `entry` (or off) on the branch; a file schema also stores its path for `/reload`. */
function record(env: Env, entry: SchemaEntry | undefined): void {
  // oxlint-disable-next-line unicorn/no-null -- the entry's wire format is `{ name: null }` for off
  const data: { name: string | null; path?: string } = { name: entry?.name ?? null };
  if (entry?.source === 'file' && entry.path !== undefined) {
    data.path = entry.path;
  }
  env.pi.appendEntry(ENTRY_TYPE, data);
}

/** Selects `entry` (or off) and records it on the branch; `{ name: null }` is off. */
export function select(env: Env, entry?: SchemaEntry): void {
  const { session } = env;
  // An explicit choice replaces a failed `--schema`.
  session.flagFailed = false;
  applySelection(env, entry);
  record(env, entry);
}

/** Turns structured output off and records it on the branch. */
export function deselect(env: Env): void {
  select(env);
}

function stringFlag(pi: ExtensionAPI, name: string): string | undefined {
  const value = pi.getFlag(name);
  return typeof value === 'string' && value !== '' ? value : undefined;
}

type Chosen = { readonly name: string | undefined; readonly path?: string } | undefined;

/** The branch's schema: by path for a file schema, by name otherwise; warns when it is missing. */
function entryFor(env: Env, ctx: ExtensionContext, chosen: Chosen): SchemaEntry | undefined {
  if (chosen?.name === undefined) {
    return undefined;
  }
  const { loaded } = env.session;
  let entry: SchemaEntry | undefined;
  let reason = `no schema named ${chosen.name}`;
  if (chosen.path === undefined) {
    entry = loaded.schemas.get(chosen.name);
  } else {
    const resolved = resolveSchema(env.deps.fs, chosen.path, { loaded, cwd: ctx.cwd });
    entry = resolved.ok ? resolved.entry : undefined;
    if (!resolved.ok) {
      reason = resolved.error;
    }
  }
  const { session } = env;
  if (entry !== undefined) {
    return entry;
  }
  const key = `${chosen.name}\0${chosen.path ?? ''}`;
  if (session.warned !== key) {
    session.warned = key;
    report(
      env,
      ctx,
      `structured-output: schema ${chosen.name} is not available (${reason}); output is off`,
      'warning',
    );
  }
  return entry;
}

function sameSelection(a: Chosen, b: { name?: string; path?: string } | undefined): boolean {
  return a?.name === b?.name && a?.path === b?.path;
}

/** Re-applies the branch's selection; warns when its schema no longer exists. */
export function followBranch(env: Env, ctx: ExtensionContext): void {
  const { session } = env;
  if (session.flagFailed && session.outPath !== undefined) {
    // The failed `--schema` result stays in the outcome file: the branch cannot turn output on.
    syncActive(env, false);
    return;
  }
  const chosen = selectedFromBranch(ctx.sessionManager.getBranch());
  if (sameSelection(chosen, session.selected)) {
    syncActive(env, chosen?.name !== undefined);
    return;
  }
  applySelection(env, entryFor(env, ctx, chosen));
}

/** Applies `--schema`. When it cannot be resolved, reports, writes the failure and turns output off. */
function applyFlag(env: Env, ctx: ExtensionContext, arg: string): void {
  const { session } = env;
  const resolved = resolveSchema(env.deps.fs, arg, { loaded: session.loaded, cwd: ctx.cwd });
  if (!resolved.ok) {
    const message = `structured-output: --schema: ${resolved.error}`;
    report(env, ctx, message, 'error');
    writeResult(env, ctx, { ok: false, schema: arg, error: message });
    // `followBranch` honours this while `--structured-out` is set, so the branch cannot replace it.
    session.flagFailed = true;
    applySelection(env);
    return;
  }
  const { entry } = resolved;
  const branch = selectedFromBranch(ctx.sessionManager.getBranch());
  applySelection(env, entry);
  if (!sameSelection(branch, entry)) {
    record(env, entry);
  }
}

/** Loads the schemas, picks the selection (`--schema` wins only on startup) and starts a run. */
export function startSession(
  env: Env,
  event: { readonly reason: string },
  ctx: ExtensionContext,
): void {
  const { deps, session, pi } = env;
  // Neutral: only a user prompt (`before_agent_start`) starts a run that reminds and publishes.
  session.run = beginRun();
  session.loaded = loadSchemas(deps.fs, {
    globalDir: deps.globalDir,
    // A project schema steers the model's output: read it only for a trusted project.
    projectDir: ctx.isProjectTrusted() ? join(ctx.cwd, CONFIG_DIR_NAME, 'schemas') : undefined,
  });
  if (session.loaded.skipped.length > 0) {
    report(
      env,
      ctx,
      `structured-output: skipped schema files:\n${session.loaded.skipped.join('\n')}`,
      'warning',
    );
  }
  const out = stringFlag(pi, 'structured-out');
  session.outPath = out === undefined ? undefined : resolve(ctx.cwd, out);
  session.selected = undefined;
  session.flagFailed = false;
  session.warned = undefined;
  const flag = stringFlag(pi, 'schema');
  if (flag !== undefined && event.reason === 'startup') {
    applyFlag(env, ctx, flag);
  } else {
    followBranch(env, ctx);
  }
}
