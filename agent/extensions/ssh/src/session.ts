/* oxlint-disable typescript/prefer-readonly-parameter-types, unicorn/no-null -- pi's extension API and context types are mutable platform types; the ssh:target entry stores null for "disconnected" */
import type {
  ExtensionAPI,
  ExtensionContext,
  UserBashEventResult,
} from '@earendil-works/pi-coding-agent';

import { defaultConfig } from './config.ts';
import type { SshConfig } from './config.ts';
import { createBashOps } from './ops/bash.ts';
import { buildProbe, parseProbe } from './probe.ts';
import { rewritePrompt } from './prompt.ts';
import { remoteCwdMap } from './remote.ts';
import type { Remote } from './remote.ts';
import { STATUS_KEY, publishStatus, statusText } from './status.ts';
import type { RemoteState } from './status.ts';
import { parseTarget } from './target.ts';
import type { Target } from './target.ts';
import { REMOVED_WHILE_REMOTE } from './tools.ts';
import { MS_PER_SECOND, Transport } from './transport.ts';
import type { SpawnFn } from './transport.ts';

export const ENTRY_TYPE = 'ssh:target';
const STDERR_LIMIT = 500;

export type Connection = Remote & {
  /** The target as typed, for `/ssh` and the reconnect hint. */
  readonly target: string;
  /** Active tools before connecting, restored on disconnect. */
  readonly savedTools: readonly string[];
};

export type SessionDeps = {
  readonly spawn: SpawnFn;
  readonly controlDir: () => string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `undefined`: no entry on the branch; `null`: the latest entry is a disconnect. */
export function savedTarget(ctx: ExtensionContext): string | null | undefined {
  for (const entry of ctx.sessionManager.getBranch().toReversed()) {
    if (entry.type === 'custom' && entry.customType === ENTRY_TYPE && isRecord(entry.data)) {
      const { target } = entry.data;
      if (typeof target === 'string' || target === null) {
        return target;
      }
    }
  }
  return undefined;
}

/** The connection state and the transitions between local and remote. */
export class SshSession {
  private config: SshConfig = defaultConfig();
  private current: Connection | undefined;
  private readonly pi: ExtensionAPI;
  private readonly deps: SessionDeps;

  public constructor(pi: ExtensionAPI, deps: SessionDeps) {
    this.pi = pi;
    this.deps = deps;
  }

  public configure(config: SshConfig): void {
    this.config = config;
  }

  public get connection(): Connection | undefined {
    return this.current;
  }

  /** Restores the local tools, closes the master and publishes `active: null`. */
  public async disconnect(ctx: ExtensionContext, persist: boolean): Promise<void> {
    const { current } = this;
    if (current === undefined) {
      return;
    }
    this.current = undefined;
    this.pi.setActiveTools([...current.savedTools]);
    await current.transport.close();
    publishStatus(this.pi.events);
    ctx.ui.setStatus(STATUS_KEY, undefined);
    if (persist) {
      this.pi.appendEntry(ENTRY_TYPE, { target: null });
    }
  }

  /** Runs the probe and parses it. Returns the state, or the message that explains the refusal. */
  private async readProbe(transport: Transport, target: Target): Promise<RemoteState | string> {
    const timeoutMs =
      (this.config.connectTimeoutSec + this.config.operationTimeoutSec) * MS_PER_SECOND;
    const result = await transport.exec(buildProbe(target.path), { timeoutMs });
    if (result.code !== 0) {
      const detail = result.stderr.trim().slice(0, STDERR_LIMIT);
      return `ssh: cannot connect to ${target.host}: ${detail}`;
    }
    const probe = parseProbe(result.stdout.toString('utf8'));
    if (!probe.ok) {
      return probe.reason;
    }
    return {
      host: target.host,
      path: probe.cwd,
      os: probe.os,
      tools: probe.tools,
      since: Date.now(),
    };
  }

  /** Notifies and returns undefined when the remote cannot be used. */
  private async probe(
    transport: Transport,
    target: Target,
    ctx: ExtensionContext,
  ): Promise<RemoteState | undefined> {
    let outcome: RemoteState | string;
    try {
      outcome = await this.readProbe(transport, target);
    } catch (error: unknown) {
      outcome = `ssh: cannot connect to ${target.host}: ${describe(error)}`;
    }
    if (typeof outcome === 'string') {
      ctx.ui.notify(outcome, 'error');
      await transport.close();
      return undefined;
    }
    return outcome;
  }

  /** Disconnects first when connected. On any failure the session stays local. */
  public async connect(input: string, ctx: ExtensionContext): Promise<void> {
    let target: Target;
    try {
      target = parseTarget(input);
    } catch (error: unknown) {
      ctx.ui.notify(describe(error), 'error');
      return;
    }
    await this.disconnect(ctx, false);
    const transport = new Transport({
      host: target.host,
      target: input,
      config: this.config,
      controlDir: this.deps.controlDir(),
      spawn: this.deps.spawn,
    });
    const state = await this.probe(transport, target, ctx);
    if (state !== undefined) {
      this.activate({ transport, state, target: input }, ctx);
    }
  }

  private activate(
    found: { transport: Transport; state: RemoteState; target: string },
    ctx: ExtensionContext,
  ): void {
    const savedTools = this.pi.getActiveTools();
    this.current = {
      ...found,
      localCwd: ctx.cwd,
      operationTimeoutMs: this.config.operationTimeoutSec * MS_PER_SECOND,
      savedTools,
    };
    this.pi.setActiveTools(savedTools.filter((name) => !REMOVED_WHILE_REMOTE.includes(name)));
    ctx.ui.setStatus(STATUS_KEY, statusText(found.state));
    publishStatus(this.pi.events, found.state);
    this.pi.appendEntry(ENTRY_TYPE, { target: found.target });
  }

  /** On resume or fork: offers to reconnect to the target the session last used. */
  public async offerReconnect(ctx: ExtensionContext): Promise<void> {
    const saved = savedTarget(ctx);
    if (saved === undefined || saved === null) {
      return;
    }
    if (!ctx.hasUI) {
      this.pi.appendEntry('ssh:skipped', {
        target: saved,
        reason: 'no UI to confirm the reconnect; staying local',
      });
      return;
    }
    if (await ctx.ui.confirm('Reconnect over SSH?', saved)) {
      await this.connect(saved, ctx);
    }
  }

  /** `--ssh` always wins; otherwise a resumed or forked session may offer its saved target. */
  public async start(
    reason: string,
    flag: string | boolean | undefined,
    ctx: ExtensionContext,
  ): Promise<void> {
    if (typeof flag === 'string' && flag !== '') {
      await this.connect(flag, ctx);
    } else if (reason === 'resume' || reason === 'fork') {
      await this.offerReconnect(ctx);
    }
    if (this.current === undefined) {
      publishStatus(this.pi.events);
    }
  }

  /** The prompt rewrite for the next turn; undefined while local. */
  public systemPrompt(prompt: string): string | undefined {
    if (this.current === undefined) {
      return undefined;
    }
    const { host, path } = this.current.state;
    return rewritePrompt(prompt, { host, path });
  }

  /** `!` and `!!` commands run on the remote while connected. */
  public userBash(): UserBashEventResult | undefined {
    if (this.current === undefined) {
      return undefined;
    }
    return { operations: createBashOps(this.current.transport, remoteCwdMap(this.current)) };
  }
}
