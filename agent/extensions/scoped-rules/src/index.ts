/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
/* oxlint-disable unicorn/no-useless-undefined -- pi handlers return undefined to leave an event unchanged */
/* oxlint-disable require-await -- pi types a command handler as returning a Promise */
import { completeSubcommands, isRecord } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { realDeps } from './deps.ts';
import type { Deps } from './deps.ts';
import { formatRules } from './format.ts';
import type { RuleMatch } from './format.ts';
import { loadRules } from './load.ts';
import { matchRules } from './match.ts';
import type { Matched, Rule } from './match.ts';
import { rebuildShown, SHOWN_ENTRY } from './shown.ts';

export { realDeps } from './deps.ts';
export type { Deps } from './deps.ts';

const RESULT_TOOLS = new Set(['read', 'grep', 'find', 'ls']);
const EDIT_TOOLS = new Set(['edit', 'write']);

const SUBCOMMANDS = [
  { value: 'check', description: 'List the rules that match a path' },
  { value: 'reload', description: 'Reload rule files' },
] as const;

const USAGE = 'Usage: /rules [check <path> | reload]';

type State = {
  rules: Rule[];
  warnings: string[];
  skipped: string[];
  shown: Set<string>;
  /** Rule files that a block showed in the current turn; the model has not seen them yet. */
  blockedThisTurn: Set<string>;
};

function pathOf(input: unknown): string | undefined {
  // VERIFY (scoped-rules spec §4): read/edit/write require `path`; grep/find/ls have it optional.
  // Checked against the 1.7.0 tool inputs; without a path the call targets cwd and never matches.
  return isRecord(input) && typeof input['path'] === 'string' && input['path'] !== ''
    ? input['path']
    : undefined;
}

function unshown(state: State, matched: Matched[], includeBlocked = false): RuleMatch[] {
  return matched
    .filter(
      ({ rule }) =>
        !state.shown.has(rule.file) || (includeBlocked && state.blockedThisTurn.has(rule.file)),
    )
    .map(({ rule, glob }) => ({ file: rule.file, body: rule.body, glob }));
}

/** Remembers that `files` were shown. The entry keeps the state independent of how a tool result is stored. */
function recordShown(pi: ExtensionAPI, state: State, files: readonly string[]): void {
  const fresh = files.filter((file) => !state.shown.has(file));
  for (const file of files) {
    state.shown.add(file);
  }
  if (fresh.length > 0) {
    pi.appendEntry(SHOWN_ENTRY, { files: fresh });
  }
}

/** A block showed the rules; the model has not seen them until the next turn (see `blockedThisTurn`). */
function markBlocked(pi: ExtensionAPI, state: State, files: readonly string[]): void {
  recordShown(pi, state, files);
  for (const file of files) {
    state.blockedThisTurn.add(file);
  }
}

function warn(ctx: ExtensionContext, message: string): void {
  if (ctx.hasUI) {
    ctx.ui.notify(message, 'warning');
  } else {
    // oxlint-disable-next-line no-console -- without a UI there is nobody to notify; stderr keeps stdout clean
    console.error(message);
  }
}

function reload(state: State, ctx: ExtensionContext, deps: Deps): void {
  const loaded = loadRules(deps.fs, {
    globalDir: deps.globalDir(),
    // Project rules are instructions fed to the model: read them only from a trusted project.
    projectDir: ctx.isProjectTrusted() ? deps.projectDir(ctx.cwd) : undefined,
  });
  state.rules = loaded.rules;
  state.warnings = loaded.warnings;
  state.skipped = loaded.skipped;
  for (const message of [...loaded.skipped, ...loaded.warnings]) {
    warn(ctx, message);
  }
}

function rebuild(state: State, ctx: ExtensionContext): void {
  state.shown = rebuildShown(ctx.sessionManager.getBranch());
  state.blockedThisTurn = new Set();
}

function list(state: State): string {
  if (state.rules.length === 0 && state.skipped.length === 0 && state.warnings.length === 0) {
    return 'scoped-rules: no rules';
  }
  const lines = state.rules.map(
    (rule) =>
      `${rule.file} (${rule.source}) ${state.shown.has(rule.file) ? 'shown' : 'not shown'}\n` +
      `  globs: ${rule.globs.join(', ')}\n  ${rule.description}`,
  );
  return [
    `scoped-rules: ${String(state.rules.length)} rule(s)`,
    ...lines,
    ...state.warnings.map((warning) => `warning: ${warning}`),
    ...state.skipped.map((message) => `skipped: ${message}`),
  ].join('\n');
}

function check(state: State, cwd: string, path: string): string {
  if (path === '') {
    return 'Usage: /rules check <path>';
  }
  const matched = matchRules(state.rules, cwd, path);
  return matched.length === 0
    ? `scoped-rules: no rule matches ${path}`
    : [
        `scoped-rules: rules for ${path}`,
        ...matched.map(({ rule, glob }) => `${rule.file} (${rule.source}) via ${glob}`),
      ].join('\n');
}

/**
 * Shows rules with path globs the first time the agent reads or searches a matching path, and
 * blocks the first edit or write of a matching path until the rules were shown.
 */
export function createScopedRules(pi: ExtensionAPI, deps: Deps): void {
  const state: State = {
    rules: [],
    warnings: [],
    skipped: [],
    shown: new Set(),
    blockedThisTurn: new Set(),
  };

  pi.on('session_start', (_event, ctx) => {
    reload(state, ctx, deps);
    rebuild(state, ctx);
  });
  pi.on('session_tree', (_event, ctx) => {
    rebuild(state, ctx);
  });
  pi.on('session_compact', (_event, ctx) => {
    rebuild(state, ctx);
  });

  pi.on('turn_start', () => {
    state.blockedThisTurn = new Set();
  });

  pi.on('tool_call', (event, ctx) => {
    const path = pathOf(event.input);
    if (!EDIT_TOOLS.has(event.toolName) || path === undefined) {
      return undefined;
    }
    // pi runs every tool_call check of a batch before the model sees any result, so a rule that
    // a block showed in this turn still blocks the other edits of the turn: each carries the rule.
    // A nested call (from a subagent) never reaches this transcript: block it, mark nothing.
    const nested = event.parentToolCallId !== undefined;
    const formatted = formatRules(unshown(state, matchRules(state.rules, ctx.cwd, path), !nested));
    if (formatted.files.length === 0) {
      return undefined;
    }
    if (!nested) {
      markBlocked(pi, state, formatted.files);
    }
    return {
      block: true,
      reason: `Project rules apply to ${path}. Follow them, then retry:\n${formatted.text}`,
    };
  });

  pi.on('tool_result', (event, ctx) => {
    const path = pathOf(event.input);
    // A nested result does not reach the transcript: do not append or mark.
    if (
      !RESULT_TOOLS.has(event.toolName) ||
      event.isError ||
      path === undefined ||
      event.parentToolCallId !== undefined
    ) {
      return undefined;
    }
    const formatted = formatRules(unshown(state, matchRules(state.rules, ctx.cwd, path)));
    if (formatted.files.length === 0) {
      return undefined;
    }
    recordShown(pi, state, formatted.files);
    const content = [...event.content, { type: 'text' as const, text: formatted.text }];
    // Replacing `content` without `structuredContent` would drop it.
    return event.structuredContent === undefined
      ? { content }
      : { content, structuredContent: event.structuredContent };
  });

  pi.registerCommand('rules', {
    description: 'List scoped rules, check a path, or reload rule files',
    getArgumentCompletions: (prefix: string) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      const text = args.trim();
      const [sub = ''] = text.split(/\s+/u);
      if (sub === '') {
        ctx.ui.notify(list(state), 'info');
      } else if (sub === 'reload') {
        reload(state, ctx, deps);
        ctx.ui.notify(`scoped-rules: reloaded ${String(state.rules.length)} rule(s)`, 'info');
      } else if (sub === 'check') {
        ctx.ui.notify(check(state, ctx.cwd, text.slice('check'.length).trim()), 'info');
      } else {
        ctx.ui.notify(USAGE, 'info');
      }
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function scopedRules(pi: ExtensionAPI): void {
  createScopedRules(pi, realDeps);
}
