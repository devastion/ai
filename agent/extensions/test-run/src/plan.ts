import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { describeError } from '@devastion/pi-lib';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import { rerunSelection } from './command.ts';
import type { Selection } from './command.ts';
import { OVERRIDE_PATH, parseOverride } from './config.ts';
import type { Override } from './config.ts';
import type { Deps } from './deps.ts';
import { detectRunner, groupTargets } from './detect.ts';
import type { Detected } from './detect.ts';
import type { RootFailures } from './state.ts';
import type { RunnerName } from './types.ts';

export type Params = {
  readonly targets?: readonly string[] | undefined;
  readonly name?: string | undefined;
  readonly failed?: boolean | undefined;
  readonly timeoutSec?: number | undefined;
};

/** One run: a root, a runner and what to select in it. */
export type RunPlan = {
  readonly root: string;
  readonly runner: RunnerName;
  readonly selection: Selection;
  readonly detected: Detected | undefined;
  readonly override: Override | undefined;
};

export type Planned =
  | { readonly kind: 'plans'; readonly plans: RunPlan[]; readonly unsupported: string[] }
  | { readonly kind: 'nothing' }
  /** The call asked for something that is not run: the error names it. */
  | { readonly kind: 'rejected'; readonly error: string };

export type Loaded =
  | { readonly kind: 'none' }
  | { readonly kind: 'ok'; readonly override: Override }
  | { readonly kind: 'invalid'; readonly error: string };

export function unsupported(dir: string): string {
  return `unsupported: no test runner detected in ${dir}. Use bash.`;
}

/** The project override, read only when the project is trusted. An invalid file is an error. */
export function loadOverride(deps: Deps, ctx: ExtensionContext): Loaded {
  if (!ctx.isProjectTrusted()) {
    return { kind: 'none' };
  }
  const text = deps.fs.read(join(ctx.cwd, OVERRIDE_PATH));
  if (text === undefined) {
    return { kind: 'none' };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error: unknown) {
    return { kind: 'invalid', error: `${OVERRIDE_PATH}: not valid JSON (${describeError(error)})` };
  }
  const parsed = parseOverride(raw);
  return parsed.kind === 'ok' ? { kind: 'ok', override: parsed.override } : parsed;
}

function relativeTargets(root: string, targets: readonly string[]): string[] {
  return targets.map((target) => relative(root, target) || '.');
}

function isOutside(from: string, path: string): boolean {
  const rel = relative(from, path);
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

type Checked =
  | { readonly kind: 'ok'; readonly targets: string[] }
  | { readonly kind: 'rejected'; readonly error: string };

/**
 * Targets as absolute paths inside the project. A target that starts with `-` would be read by the
 * runner as a flag (`--import=...`, `--config=...`), so it is refused, as is any path outside `cwd`.
 */
function checkTargets(cwd: string, targets: readonly string[]): Checked {
  const checked: string[] = [];
  for (const target of targets) {
    if (target.startsWith('-')) {
      return {
        kind: 'rejected',
        error: `test_run: target "${target}" starts with "-" and would be read as a runner flag`,
      };
    }
    const absolute = resolve(cwd, target);
    if (isOutside(cwd, absolute)) {
      return {
        kind: 'rejected',
        error: `test_run: target "${target}" is outside the project (${cwd})`,
      };
    }
    checked.push(absolute);
  }
  return { kind: 'ok', targets: checked };
}

/** What a runner would read as a flag: a target, or a pytest `-k` expression, that starts with `-`. */
function flagLike(plan: RunPlan): string | undefined {
  const { targets, namePattern } = plan.selection;
  const target = targets.find((item) => item.startsWith('-'));
  if (target !== undefined) {
    return `target "${target}" starts with "-" and would be read as a runner flag`;
  }
  if (plan.runner === 'pytest' && namePattern?.startsWith('-') === true) {
    return `name "${namePattern}" starts with "-" and would be read as a pytest flag`;
  }
  return undefined;
}

function rejectFlagLike(planned: Planned): Planned {
  if (planned.kind !== 'plans') {
    return planned;
  }
  for (const plan of planned.plans) {
    const problem = flagLike(plan);
    if (problem !== undefined) {
      return { kind: 'rejected', error: `test_run: ${problem}` };
    }
  }
  return planned;
}

function planFailed(
  deps: Deps,
  lastFailures: readonly RootFailures[],
  override: Override | undefined,
): Planned {
  const entries = lastFailures.filter((entry) => entry.failures.length > 0);
  if (entries.length === 0) {
    return { kind: 'nothing' };
  }
  const plans: RunPlan[] = [];
  const missing: string[] = [];
  for (const { root, runner, failures } of entries) {
    const selection = rerunSelection(runner, failures);
    const found = detectRunner(root, [], deps.fs);
    if (override !== undefined) {
      plans.push({ root, runner, selection, detected: undefined, override });
    } else if (found.kind === 'found') {
      plans.push({
        root,
        runner,
        selection,
        detected: { ...found.detected, runner },
        override: undefined,
      });
    } else {
      missing.push(unsupported(root));
    }
  }
  return { kind: 'plans', plans, unsupported: missing };
}

function planOverride(
  ctx: ExtensionContext,
  params: Params,
  targets: readonly string[],
  override: Override,
): Planned {
  const root = resolve(ctx.cwd, override.cwd ?? '.');
  if (isOutside(ctx.cwd, root)) {
    return {
      kind: 'rejected',
      error: `test_run: override cwd "${override.cwd ?? '.'}" is outside the project (${ctx.cwd})`,
    };
  }
  const selection: Selection = {
    targets: relativeTargets(root, targets),
    namePattern: params.name,
    onlyFailed: false,
  };
  const plan: RunPlan = { root, runner: override.runner, selection, detected: undefined, override };
  return { kind: 'plans', plans: [plan], unsupported: [] };
}

function planDetected(
  deps: Deps,
  ctx: ExtensionContext,
  params: Params,
  checked: readonly string[],
): Planned {
  const plans: RunPlan[] = [];
  const missing: string[] = [];
  for (const { detection, targets } of groupTargets(ctx.cwd, checked, deps.fs)) {
    if (detection.kind === 'none') {
      missing.push(unsupported(detection.dir));
    } else {
      const { detected } = detection;
      plans.push({
        root: detected.root,
        runner: detected.runner,
        selection: {
          targets: relativeTargets(detected.root, targets),
          namePattern: params.name,
          onlyFailed: false,
        },
        detected,
        override: undefined,
      });
    }
  }
  return { kind: 'plans', plans, unsupported: missing };
}

export type PlanInput = {
  readonly deps: Deps;
  readonly lastFailures: readonly RootFailures[];
  readonly ctx: ExtensionContext;
  readonly params: Params;
  readonly override: Override | undefined;
};

/** One plan per root. `failed` repeats the last failures; an override replaces detection. */
export function planRuns(input: PlanInput): Planned {
  const { deps, lastFailures, ctx, params, override } = input;
  if (params.failed === true) {
    return rejectFlagLike(planFailed(deps, lastFailures, override));
  }
  const checked = checkTargets(ctx.cwd, params.targets ?? []);
  if (checked.kind === 'rejected') {
    return checked;
  }
  return rejectFlagLike(
    override === undefined
      ? planDetected(deps, ctx, params, checked.targets)
      : planOverride(ctx, params, checked.targets, override),
  );
}
