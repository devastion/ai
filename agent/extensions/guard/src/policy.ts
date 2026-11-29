import type { AllowEntry } from './config-schema.ts';
import type { EffectiveRule, GuardConfig } from './config.ts';
import {
  allowedRoots,
  isInsideRoots,
  matchesGlob,
  nodePathDeps,
  resolveLexical,
  resolvePath,
} from './paths.ts';
import type { PathDeps } from './paths.ts';
import type { Action, RuleKind } from './rules.ts';
import { compileShellPattern, segments } from './shell.ts';
import { classifyTool, extractPaths, placeCwd, shellTextOf } from './tools.ts';

export type ToolCall = {
  readonly toolName: string;
  readonly input: Readonly<Record<string, unknown>>;
};

export type RuleRef = {
  readonly id: string;
  readonly reason: string;
  readonly source: EffectiveRule['source'];
};

export type Verdict = {
  readonly decision: Action;
  readonly rule?: RuleRef;
};

/** Where a call runs. `deps` is injectable so tests can fake the file system. */
export type Place = { readonly cwd: string; readonly deps: PathDeps };

type PathKind = 'read-path' | 'write-path';

const ACTION_RANK: Readonly<Record<Action, number>> = { allow: 0, ask: 1, deny: 2 };

const NO_COMMAND: RuleRef = {
  id: 'tool.unrecognised-input',
  reason: 'Shell tool call without a command string',
  source: 'default',
};
const NO_PATH: RuleRef = {
  id: 'tool.unrecognised-path',
  reason: 'Path tool call without a recognisable path field',
  source: 'default',
};

type ShellEntry = { readonly rule: EffectiveRule; readonly patterns: readonly RegExp[] };
type AllowCompiled = { readonly entry: AllowEntry; readonly pattern: RegExp | undefined };

type Compiled = {
  readonly shell: readonly ShellEntry[];
  readonly paths: readonly EffectiveRule[];
  readonly allow: readonly AllowCompiled[];
};

const cache = new WeakMap<GuardConfig, Compiled>();

function compile(config: GuardConfig): Compiled {
  const cached = cache.get(config);
  if (cached !== undefined) {
    return cached;
  }
  const active = config.rules.filter((rule) => rule.action !== 'allow');
  const compiled: Compiled = {
    shell: active
      .filter((rule) => rule.kind === 'shell')
      .map((rule) => ({
        rule,
        patterns: rule.pathTokens === true ? [] : rule.match.map(compileShellPattern),
      })),
    paths: active.filter((rule) => rule.kind !== 'shell'),
    allow: config.allow.map((entry) => ({
      entry,
      pattern: entry.kind === 'shell' ? compileShellPattern(entry.match) : undefined,
    })),
  };
  cache.set(config, compiled);
  return compiled;
}

type Context = {
  readonly config: GuardConfig;
  readonly compiled: Compiled;
  readonly place: Place;
};

function pick(hits: readonly EffectiveRule[]): Verdict {
  const [first, ...rest] = hits;
  if (first === undefined) {
    return { decision: 'allow' };
  }
  const best = rest.reduce(
    (top, hit) => (ACTION_RANK[hit.action] > ACTION_RANK[top.action] ? hit : top),
    first,
  );
  return { decision: best.action, rule: { id: best.id, reason: best.reason, source: best.source } };
}

function kindApplies(ruleKind: RuleKind, callKind: PathKind): boolean {
  return ruleKind === 'path' || ruleKind === callKind;
}

function shellAllowed(ctx: Context, segment: string): boolean {
  return ctx.compiled.allow.some(
    ({ entry, pattern }) => entry.kind === 'shell' && pattern?.test(segment) === true,
  );
}

function pathAllowed(ctx: Context, callKind: PathKind, target: string): boolean {
  return ctx.compiled.allow.some(
    ({ entry }) =>
      entry.kind !== 'shell' &&
      kindApplies(entry.kind, callKind) &&
      matchesGlob(target, entry.match, ctx.place.deps),
  );
}

function globsHit(target: string, rule: EffectiveRule, deps: PathDeps): boolean {
  return (
    rule.match.some((glob) => matchesGlob(target, glob, deps)) &&
    !(rule.except ?? []).some((glob) => matchesGlob(target, glob, deps))
  );
}

const TOKEN_SPLIT = /[\s'"`=<>(){};,|&]+/u;
const MAX_TOKEN_LENGTH = 4096;

/** Whether a command token names a secret path. `memo` caches answers within one decision. */
function tokenHitsSecret(
  ctx: Context,
  rule: EffectiveRule,
  memo: Map<string, boolean>,
): (token: string) => boolean {
  return (token) => {
    if (token === '' || token.startsWith('-') || token.length > MAX_TOKEN_LENGTH) {
      return false;
    }
    const known = memo.get(token);
    if (known !== undefined) {
      return known;
    }
    const hit = globsHit(
      resolveLexical(token, ctx.place.cwd, ctx.place.deps),
      rule,
      ctx.place.deps,
    );
    memo.set(token, hit);
    return hit;
  };
}

function segmentHits(
  ctx: Context,
  entry: ShellEntry,
  memo: Map<string, boolean>,
): (segment: string) => boolean {
  if (entry.rule.pathTokens !== true) {
    return (segment) => entry.patterns.some((pattern) => pattern.test(segment));
  }
  const hitsSecret = tokenHitsSecret(ctx, entry.rule, memo);
  return (segment) => segment.split(TOKEN_SPLIT).some((token) => hitsSecret(token));
}

function decideShell(ctx: Context, command: string): Verdict {
  const all = segments(command);
  const memo = new Map<string, boolean>();
  const hits = ctx.compiled.shell
    .filter((entry) => {
      const candidates = entry.rule.fullCommandOnly === true ? all.slice(0, 1) : all;
      const matched = candidates.filter(segmentHits(ctx, entry, memo));
      // An allow entry exempts a hit only from `ask`, and only when it matches every segment that hit.
      const exempt =
        entry.rule.action === 'ask' && matched.every((segment) => shellAllowed(ctx, segment));
      return matched.length > 0 && !exempt;
    })
    .map((entry) => entry.rule);
  return pick(hits);
}

function pathHit(
  ctx: Context,
  callKind: PathKind,
  roots: readonly string[],
): (rule: EffectiveRule, target: string) => boolean {
  return (rule, target) => {
    const matched =
      rule.outsideRoots === true
        ? !isInsideRoots(target, roots)
        : globsHit(target, rule, ctx.place.deps);
    return matched && !(rule.action === 'ask' && pathAllowed(ctx, callKind, target));
  };
}

function decidePath(ctx: Context, callKind: PathKind, call: ToolCall): Verdict {
  const extracted = extractPaths(call.toolName, call.input);
  if (!extracted.recognised) {
    return { decision: 'ask', rule: NO_PATH };
  }
  const { cwd, deps } = ctx.place;
  const targets = extracted.paths.map((raw) => resolvePath(raw, cwd, deps));
  const hit = pathHit(ctx, callKind, allowedRoots(cwd, ctx.config.extraRoots, deps));
  return pick(
    ctx.compiled.paths.filter(
      (rule) => kindApplies(rule.kind, callKind) && targets.some((target) => hit(rule, target)),
    ),
  );
}

function resolvePlace(where: Place | string): Place {
  return typeof where === 'string' ? { cwd: where, deps: nodePathDeps } : where;
}

/**
 * Decide one tool call. Pure apart from `deps.realpath`; spawns nothing. Precedence is
 * `deny` > `ask` > `allow`; among equal actions the first rule in config order is reported.
 * Pass a cwd, or a {@link Place} to fake the file system.
 */
export function decide(call: ToolCall, config: GuardConfig, where: Place | string): Verdict {
  const kind = classifyTool(call.toolName, config.toolKinds, call.input);
  const resolved = resolvePlace(where);
  const place: Place = {
    ...resolved,
    cwd: placeCwd(call.toolName, call.input, resolved.cwd, resolved.deps),
  };
  const ctx: Context = { config, compiled: compile(config), place };
  if (kind === 'other') {
    return { decision: 'allow' };
  }
  if (kind === 'shell') {
    const command = shellTextOf(call.toolName, call.input);
    return command === undefined
      ? { decision: 'ask', rule: NO_COMMAND }
      : decideShell(ctx, command);
  }
  return decidePath(ctx, kind, call);
}

/** Without a UI nobody can confirm, so `ask` becomes `deny`. */
export function settle(verdict: Verdict, hasUI: boolean): Action {
  return verdict.decision === 'ask' && !hasUI ? 'deny' : verdict.decision;
}
