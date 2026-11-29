import { describeError, emitMetric, isRecord } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { defaultConfig } from './config.ts';
import type { CheckpointConfig, LoadResult } from './config.ts';
import { ENTRY_TYPE } from './entries.ts';
import { isGitMissing } from './errors.ts';
import { currentSeconds, deleteStaleSessions, gcIfDue, trimChain } from './maintenance.ts';
import { isReadOnlyCommand } from './readonly.ts';
import { SerialQueue } from './serial.ts';
import { Shadow, shadowDirFor } from './shadow.ts';
import type { GitRunner } from './shadow.ts';
import { countOwn, takeSnapshot } from './snapshot.ts';
import type { SnapshotOutcome } from './snapshot.ts';

export const STATUS_KEY = 'checkpoint';
export const SSH_REFUSAL = 'Checkpoints are local only; disconnect SSH first.';
export const IDLE_REFUSAL = 'Restore only works while the agent is idle, with a UI.';

const PROMPT_KEPT = 200;
const SKIPPED_KEPT = 50;
const SESSION_FILE_ID = /_(?<id>[^_/\\]+)\.jsonl$/u;

export type SessionDeps = {
  readonly run: GitRunner;
  readonly root: () => string;
  readonly loadConfig: () => Promise<LoadResult>;
};

/** The id of a fork's parent session, read from the parent's file name `<timestamp>_<id>.jsonl`. */
export function parentSessionId(parentSession: string | undefined): string | undefined {
  return parentSession === undefined
    ? undefined
    : SESSION_FILE_ID.exec(parentSession)?.groups?.['id'];
}

function isReadOnlyBash(input: unknown): boolean {
  return (
    isRecord(input) && typeof input['command'] === 'string' && isReadOnlyCommand(input['command'])
  );
}

/** Everything one pi session needs to snapshot and restore. One instance per extension. */
export class CheckpointSession {
  public config: CheckpointConfig = defaultConfig();
  public ssh = false;
  public shadow: Shadow | undefined;
  public parentId: string | undefined;
  public count = 0;
  private readonly pi: ExtensionAPI;
  private readonly deps: SessionDeps;
  private ctx: ExtensionContext | undefined;
  private disabled = false;
  private warnedFailure = false;
  private turn = 0;
  private turnDone = false;
  private inflight: Promise<void> | undefined;
  private prompt = '';
  private readonly queue = new SerialQueue();
  private background: Promise<void> = Promise.resolve();

  public constructor(pi: ExtensionAPI, deps: SessionDeps) {
    this.pi = pi;
    this.deps = deps;
  }

  /** Runs `job` after every earlier job, so git calls on one session never overlap. */
  public async serial<A extends unknown[], T>(
    job: (...args: A) => Promise<T>,
    ...args: A
  ): Promise<T> {
    const result = await this.queue.run(job, ...args);
    return result;
  }

  /** Resolves when background maintenance has finished. For tests. */
  public async settled(): Promise<void> {
    await this.background;
    await this.queue.idle();
  }

  public get active(): boolean {
    return this.config.enabled && !this.disabled && !this.ssh;
  }

  public get isDisabledByGit(): boolean {
    return this.disabled;
  }

  public async start(ctx: ExtensionContext): Promise<void> {
    this.ctx = ctx;
    this.disabled = false;
    this.warnedFailure = false;
    this.turnDone = false;
    this.inflight = undefined;
    this.count = 0;
    const loaded = await this.deps.loadConfig();
    this.config = loaded.config;
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    const sessionId = ctx.sessionManager.getSessionId();
    this.parentId = parentSessionId(ctx.sessionManager.getHeader()?.parentSession);
    this.shadow = new Shadow({
      dir: await shadowDirFor(this.deps.root(), ctx.cwd),
      workTree: ctx.cwd,
      sessionId,
      run: this.deps.run,
      timeoutMs: this.config.gitTimeoutMs,
    });
    if (this.config.enabled && (await this.shadow.exists())) {
      await this.refreshCount();
      this.scheduleMaintenance(ctx);
    }
    this.updateStatus();
  }

  public setCtx(ctx: ExtensionContext): void {
    this.ctx = ctx;
  }

  public onTurnStart(turnIndex: number): void {
    this.turn = turnIndex;
    this.turnDone = false;
  }

  public onPrompt(prompt: string): void {
    this.prompt = prompt.slice(0, PROMPT_KEPT);
  }

  public setSsh(active: boolean): void {
    this.ssh = active;
    this.updateStatus();
  }

  private statusText(): string | undefined {
    if (!this.config.enabled) {
      return undefined;
    }
    if (this.ssh) {
      return '⎌ off (ssh)';
    }
    return this.count > 0 ? `⎌ ${String(this.count)}` : undefined;
  }

  public updateStatus(): void {
    this.ctx?.ui.setStatus(STATUS_KEY, this.statusText());
  }

  public async refreshCount(): Promise<void> {
    const { shadow } = this;
    if (shadow === undefined) {
      return;
    }
    this.count = await this.serial(countOwn, shadow);
  }

  /** `tool_call` hook: snapshot once per turn before the first file-changing tool runs. */
  public async beforeTool(
    event: { toolName: string; input: unknown },
    ctx: ExtensionContext,
  ): Promise<void> {
    this.ctx = ctx;
    if (!this.active || !this.config.fileChangingTools.includes(event.toolName)) {
      return;
    }
    if (event.toolName === 'bash' && isReadOnlyBash(event.input)) {
      return;
    }
    if (this.turnDone) {
      return;
    }
    this.inflight ??= this.snapshotTurn();
    await this.inflight;
  }

  private async snapshotTurn(): Promise<void> {
    try {
      await this.autoSnapshot();
    } finally {
      this.turnDone = true;
      this.inflight = undefined;
    }
  }

  private async autoSnapshot(): Promise<void> {
    try {
      const outcome = await this.snapshot('auto');
      if (outcome.kind === 'too-many') {
        this.warnFailure(
          `${String(outcome.count)} files exceed maxFiles (${String(this.config.maxFiles)})`,
        );
      }
    } catch (error: unknown) {
      this.handleFailure(error);
    }
  }

  /** Captures and commits. Throws; callers decide how to report. */
  public async snapshot(reason: 'auto' | 'manual'): Promise<SnapshotOutcome> {
    const { shadow, ctx } = this;
    if (shadow === undefined || ctx === undefined) {
      throw new Error('checkpoint session has not started');
    }
    const entryId = ctx.sessionManager.getLeafId();
    const outcome = await this.serial(takeSnapshot, shadow, this.config, {
      meta: { session: shadow.sessionId, turn: this.turn, entryId, reason },
      ...(this.parentId === undefined ? {} : { parentSessionId: this.parentId }),
    });
    if (outcome.kind === 'created') {
      this.pi.appendEntry(ENTRY_TYPE, {
        commit: outcome.commit,
        tree: outcome.tree,
        turn: this.turn,
        filesChanged: outcome.filesChanged,
        prompt: this.prompt,
        skipped: outcome.skipped.slice(0, SKIPPED_KEPT),
      });
      emitMetric(this.pi.events, 'checkpoint', 'snapshot', { files: outcome.filesChanged });
      this.count += 1;
      this.updateStatus();
      this.scheduleTrim();
    }
    return outcome;
  }

  /** Publishes the metric for a finished restore: only the number of files it changed. */
  public reportRestore(files: number): void {
    emitMetric(this.pi.events, 'checkpoint', 'restore', { files });
  }

  private scheduleTrim(): void {
    this.background = this.trim();
  }

  private async trim(): Promise<void> {
    const { shadow } = this;
    if (shadow === undefined) {
      return;
    }
    try {
      await this.queue.run(trimChain, shadow, this.config.keepPerSession);
    } catch (error: unknown) {
      this.warnFailure(describeError(error));
    }
  }

  private scheduleMaintenance(ctx: ExtensionContext): void {
    this.background = this.maintain(ctx);
  }

  private async maintain(ctx: ExtensionContext): Promise<void> {
    const { shadow } = this;
    if (shadow === undefined) {
      return;
    }
    try {
      await this.queue.run(async () => {
        await deleteStaleSessions(shadow, this.config, currentSeconds());
        await gcIfDue(shadow, this.config, currentSeconds());
      });
    } catch (error: unknown) {
      ctx.ui.notify(`checkpoint: cleanup failed (${describeError(error)})`, 'warning');
    }
  }

  public handleFailure(error: unknown): void {
    if (isGitMissing(error)) {
      if (!this.disabled) {
        this.disabled = true;
        this.ctx?.ui.notify(
          'checkpoint: git not found; checkpoints are off for this session',
          'warning',
        );
      }
      return;
    }
    this.warnFailure(describeError(error));
  }

  private warnFailure(reason: string): void {
    if (this.warnedFailure) {
      return;
    }
    this.warnedFailure = true;
    this.ctx?.ui.notify(
      `checkpoint: snapshot failed (${reason}); /undo won't cover this turn`,
      'warning',
    );
  }
}
