/* oxlint-disable import/max-dependencies -- one shared-library import for the metrics event */
import { emitMetric } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { CheckerSpec } from './checkers.ts';
import type { Deps } from './deps.ts';
import { isOutside, matchesAny, posixRelative } from './paths.ts';
import { toRequest, normalizeAll, recordRun } from './record.ts';
import { resolveBin } from './resolve-bin.ts';
import { findRoot } from './roots.ts';
import { runChecker } from './run.ts';
import { Scheduler } from './scheduler.ts';
import type { Run } from './scheduler.ts';
import { keyStateFor, updateStatus } from './state.ts';
import type { RunResult, State, Target } from './state.ts';

type TargetJob = {
  readonly key: string;
  readonly target: Target;
  readonly empty: RunResult;
  readonly signal: AbortSignal;
};

function emptyResult(batch: ReadonlySet<string>): RunResult {
  return {
    outcome: { kind: 'aborted' },
    diagnostics: [],
    batch,
    elsewhere: [],
    hadErrors: new Set(),
  };
}

/** Runs checkers per key through a debounced scheduler and keeps the per-key baseline state. */
export class Engine {
  public readonly state: State;
  public readonly deps: Deps;
  readonly #pi: ExtensionAPI;
  readonly #scheduler: Scheduler<RunResult>;

  public constructor(pi: ExtensionAPI, deps: Deps, state: State) {
    this.#pi = pi;
    this.deps = deps;
    this.state = state;
    this.#scheduler = new Scheduler<RunResult>(
      deps.clock,
      () => this.state.config.debounceMs,
      this.#execute.bind(this),
    );
  }

  public dispose(): void {
    this.#scheduler.dispose();
  }

  public queue(target: Target, file: string, signal: AbortSignal | undefined): Run<RunResult> {
    const key = `${target.spec.id}\0${target.root}`;
    this.state.targets.set(key, target);
    return this.#scheduler.enqueue(key, file, signal);
  }

  /** The checkers that apply to `file` (absolute), each with its root and resolved binary. */
  public plan(file: string, ctx: ExtensionContext): Target[] {
    const rel = posixRelative(ctx.cwd, file);
    if (isOutside(rel)) {
      return [];
    }
    const result: Target[] = [];
    for (const spec of this.state.checkers) {
      const target = this.#targetFor(spec, file, ctx);
      if (target !== undefined) {
        result.push(target);
      }
    }
    return result;
  }

  public binFor(spec: CheckerSpec, root: string, ctx: ExtensionContext): string | undefined {
    const path = this.#resolveCached(spec, root, ctx);
    if (path === undefined) {
      this.#disable(spec, root, ctx);
      return undefined;
    }
    let roots = this.state.seen.get(spec.id);
    if (roots === undefined) {
      roots = new Map();
      this.state.seen.set(spec.id, roots);
    }
    roots.set(root, path);
    return path;
  }

  #targetFor(spec: CheckerSpec, file: string, ctx: ExtensionContext): Target | undefined {
    const rel = posixRelative(ctx.cwd, file);
    if (this.state.disabled.has(spec.id) || !matchesAny(rel, spec.match)) {
      return undefined;
    }
    const root = findRoot(file, spec.rootMarkers, ctx.cwd, this.deps.rootFs, spec.accept);
    if (root === undefined) {
      return undefined;
    }
    const binPath = this.binFor(spec, root, ctx);
    return binPath === undefined ? undefined : { spec, root, binPath, cwd: ctx.cwd };
  }

  #resolveCached(spec: CheckerSpec, root: string, ctx: ExtensionContext): string | undefined {
    const cacheKey = `${spec.id}\0${root}`;
    const { binCache } = this.state;
    if (!binCache.has(cacheKey)) {
      binCache.set(
        cacheKey,
        resolveBin(spec.bin, root, {
          fs: this.deps.binFs,
          env: this.deps.env,
          cwd: ctx.cwd,
          trusted: ctx.isProjectTrusted(),
        }),
      );
    }
    return binCache.get(cacheKey);
  }

  #disable(spec: CheckerSpec, root: string, ctx: ExtensionContext): void {
    if (this.state.disabled.has(spec.id)) {
      return;
    }
    this.state.disabled.add(spec.id);
    ctx.ui.notify(`diagnostics: ${spec.bin} not found for ${root}; ${spec.id} disabled`, 'warning');
  }

  async #execute(key: string, files: readonly string[], signal: AbortSignal): Promise<RunResult> {
    this.state.inFlight += 1;
    updateStatus(this.state);
    try {
      return await this.#runKey(key, files, signal);
    } finally {
      this.state.inFlight -= 1;
      updateStatus(this.state);
    }
  }

  async #runKey(key: string, files: readonly string[], signal: AbortSignal): Promise<RunResult> {
    const target = this.state.targets.get(key);
    const empty = emptyResult(new Set(files.filter((f) => f !== '')));
    if (target === undefined) {
      return empty;
    }
    const result = await this.#runTarget({ key, target, empty, signal });
    return result;
  }

  async #runTarget(job: TargetJob): Promise<RunResult> {
    const { target, empty, signal } = job;
    const started = performance.now();
    const outcome = await runChecker(
      this.#pi,
      toRequest(target, empty.batch, { tmpDir: this.deps.tmpDir, signal }),
    );
    if (outcome.kind !== 'ok') {
      return { ...empty, outcome };
    }
    emitMetric(this.#pi.events, 'diagnostics', 'run', {
      checker: target.spec.id,
      errors: outcome.diagnostics.filter((d) => d.severity === 'error').length,
      durationMs: Math.round(performance.now() - started),
    });
    this.state.ran = true;
    return this.#recorded(job, outcome.diagnostics);
  }

  #recorded(job: TargetJob, parsed: RunResult['diagnostics']): RunResult {
    const { key, target, empty } = job;
    const { batch } = empty;
    const diagnostics = normalizeAll(parsed, target).filter((d) =>
      this.state.config.severities.includes(d.severity),
    );
    const keyState = keyStateFor(this.state, key);
    const hadErrors = new Set([...batch].filter((f) => (keyState.errorFiles.get(f) ?? 0) > 0));
    const elsewhere = recordRun(keyState, { spec: target.spec, batch, diagnostics });
    return {
      ...empty,
      outcome: { kind: 'ok', diagnostics: parsed },
      diagnostics,
      elsewhere,
      hadErrors,
    };
  }
}
