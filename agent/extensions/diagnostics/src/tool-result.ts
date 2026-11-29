import type {
  ExtensionAPI,
  ExtensionContext,
  ToolResultEvent,
  ToolResultEventResult,
} from '@earendil-works/pi-coding-agent';

import type { Engine } from './engine.ts';
import { formatBlocks } from './format.ts';
import type { Block } from './format.ts';
import { posixRelative, toolPath } from './paths.ts';
import { blocksFor, limitsFor } from './report.ts';
import type { Clock, Run } from './scheduler.ts';
import { isEnabled, MESSAGE_TYPE } from './state.ts';
import type { RunResult, Target } from './state.ts';

const TIMED_OUT = Symbol('timed out');

async function withTimeout<T>(
  clock: Clock,
  promise: Promise<T>,
  ms: number,
): Promise<T | undefined> {
  let handle: unknown;
  // oxlint-disable-next-line promise/avoid-new -- a timer-backed promise has no other constructor
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    handle = clock.setTimeout(() => {
      resolve(TIMED_OUT);
    }, ms);
  });
  try {
    const result = await Promise.race([promise, timeout]);
    return result === TIMED_OUT ? undefined : result;
  } finally {
    clock.clearTimeout(handle);
  }
}

function isSuccessfulEdit(event: ToolResultEvent): boolean {
  return (event.toolName === 'edit' || event.toolName === 'write') && !event.isError;
}

/** The edited file's path from an `edit` or `write` result, or `undefined`. */
function editedPath(event: ToolResultEvent, cwd: string): string | undefined {
  const input = event.input['path'];
  return typeof input === 'string' && input !== '' ? toolPath(input, cwd) : undefined;
}

type Edit = {
  readonly event: ToolResultEvent;
  readonly ctx: ExtensionContext;
  readonly rel: string;
  readonly selected: readonly Target[];
};

type Settle = {
  readonly target: Target;
  readonly rel: string;
  readonly ctx: ExtensionContext;
  readonly nested: boolean;
  readonly born: number;
};

/** Sends diagnostics that arrive after the tool result was returned as a steer message. */
export class ToolResultHandler {
  readonly #pi: ExtensionAPI;
  readonly #engine: Engine;

  public constructor(pi: ExtensionAPI, engine: Engine) {
    this.#pi = pi;
    this.#engine = engine;
  }

  public async handle(
    event: ToolResultEvent,
    ctx: ExtensionContext,
  ): Promise<ToolResultEventResult | undefined> {
    if (!isSuccessfulEdit(event)) {
      return undefined;
    }
    this.#engine.state.ctx = ctx;
    const edit = this.#select(event, ctx);
    if (edit === undefined) {
      return undefined;
    }
    const result = await this.#report(edit);
    return result;
  }

  /** The checkers that apply to the edited file, or `undefined` when nothing should run. */
  #select(event: ToolResultEvent, ctx: ExtensionContext): Edit | undefined {
    const { state } = this.#engine;
    const file = editedPath(event, ctx.cwd);
    if (file === undefined || state.ssh || !isEnabled(state)) {
      return undefined;
    }
    const selected = this.#engine.plan(file, ctx);
    return selected.length === 0
      ? undefined
      : { event, ctx, rel: posixRelative(ctx.cwd, file), selected };
  }

  async #report(edit: Edit): Promise<ToolResultEventResult | undefined> {
    const { event, ctx, rel, selected } = edit;
    const { state } = this.#engine;
    state.changed.add(rel);
    // A nested call (for example from a codemode script) is not part of the transcript, so its
    // diagnostics go out as a steer message instead of the result.
    const nested = event.parentToolCallId !== undefined;
    const blocks: Block[] = [];
    await Promise.all(
      selected.map(async (target) => {
        blocks.push(...(await this.#settle({ target, rel, ctx, nested, born: state.generation })));
      }),
    );
    const text = formatBlocks(blocks, limitsFor(state.config));
    return text === ''
      ? undefined
      : { content: [...event.content, { type: 'text', text: `\n${text}` }] };
  }

  async #settle(job: Settle): Promise<Block[]> {
    const { target, rel, ctx, nested } = job;
    const run = this.#engine.queue(target, rel, ctx.signal);
    const { deps, state } = this.#engine;
    const finished = nested
      ? undefined
      : await withTimeout(deps.clock, run.promise, state.config.maxWaitMs);
    if (finished === undefined) {
      void this.#deliverWhenDone(job, run);
      return nested
        ? []
        : [{ kind: 'status', checker: target.spec.id, status: 'pending', text: '' }];
    }
    return ctx.signal?.aborted === true ? [] : blocksFor(target.spec, { file: rel, run }, finished);
  }

  async #deliverWhenDone(job: Settle, run: Run<RunResult>): Promise<void> {
    const { state } = this.#engine;
    try {
      const result = await run.promise;
      const text = formatBlocks(
        blocksFor(job.target.spec, { file: job.rel, run }, result),
        limitsFor(state.config),
      );
      this.#deliverLate(text, job.born);
    } catch (error: unknown) {
      job.ctx.ui.notify(
        `diagnostics: ${error instanceof Error ? error.message : String(error)}`,
        'warning',
      );
    }
  }

  #deliverLate(text: string, forGeneration: number): void {
    if (text === '' || forGeneration !== this.#engine.state.generation) {
      return;
    }
    this.#pi.sendMessage(
      { customType: MESSAGE_TYPE, content: text, display: true },
      { deliverAs: 'steer' },
    );
  }
}
