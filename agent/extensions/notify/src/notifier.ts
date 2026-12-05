import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { Channels } from './channels/send.ts';
import type { ChannelResults } from './channels/send.ts';
import { defaultConfig } from './config.ts';
import type { ConfigResult } from './config.ts';
import { buildMessage } from './message.ts';
import type { MessageData } from './message.ts';
import { promptData, promptKey } from './prompts.ts';
import type { PromptEvent } from './prompts.ts';
import { lastAssistant } from './run.ts';
import { describeState } from './status.ts';
import { shouldNotify } from './suppress.ts';
import { TerminalLink } from './terminal-link.ts';
import type { Kind, NotifyConfig, Env } from './types.ts';

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const MUTE_MAX_MINUTES = 480;
const TEST_BODY = 'Test notification';

export type Clock = {
  now: () => number;
  /** Runs `run` once after `ms`. Returns a function that cancels it. */
  setTimer: (run: () => void, ms: number) => () => void;
};

export type Deps = {
  loadConfig: () => Promise<ConfigResult>;
  clock: Clock;
  env: Env;
  platform: string;
  fetch: typeof fetch;
};

function kindOfRun(aborted: boolean, stopReason: string | undefined): Kind {
  if (aborted) {
    return 'aborted';
  }
  return stopReason === 'error' ? 'error' : 'done';
}

export class Notifier {
  private config: NotifyConfig = defaultConfig();
  private active = false;
  private generation = 0;
  private enabled = true;
  private mutedUntil: number | undefined = undefined;
  private startedAt: number | undefined = undefined;
  private cwd = '';
  private lastFire: Promise<void> = Promise.resolve();
  private readonly lastSent: Partial<Record<Kind, number>> = {};
  private readonly prompts = new Map<string, () => void>();
  private readonly link = new TerminalLink();
  private readonly channels: Channels;
  private readonly pi: ExtensionAPI;
  private readonly deps: Deps;

  public constructor(pi: ExtensionAPI, deps: Deps) {
    this.pi = pi;
    this.deps = deps;
    this.channels = new Channels({
      pi,
      env: deps.env,
      platform: deps.platform,
      fetch: deps.fetch,
      config: () => this.config,
      write: (data) => this.link.write(data),
    });
  }

  /** Does nothing outside the TUI: print, JSON and RPC modes have no one to notify. */
  public async start(ctx: ExtensionContext): Promise<void> {
    this.stop(ctx);
    const { generation } = this;
    if (ctx.mode !== 'tui') {
      return;
    }
    const { config, warnings } = await this.deps.loadConfig();
    if (generation !== this.generation) {
      return;
    }
    this.config = config;
    this.cwd = ctx.cwd;
    this.active = true;
    for (const warning of warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    this.link.attach(ctx, config.onlyWhenUnfocused);
  }

  public stop(ctx: ExtensionContext): void {
    this.generation += 1;
    for (const cancel of this.prompts.values()) {
      cancel();
    }
    this.prompts.clear();
    this.link.detach(ctx);
    this.channels.desktopFailed = false;
    this.startedAt = undefined;
    this.active = false;
  }

  public onAgentStart(): void {
    this.startedAt = this.deps.clock.now();
  }

  public async onAgentSettled(aborted: boolean, ctx: ExtensionContext): Promise<void> {
    if (!this.active) {
      return;
    }
    const last = lastAssistant(ctx.sessionManager.getBranch());
    await this.notify(kindOfRun(aborted, last?.stopReason), {
      ...this.baseData(),
      durationSec: this.takeDuration(),
      summaryText: last?.text,
    });
  }

  private takeDuration(): number | undefined {
    const { startedAt } = this;
    this.startedAt = undefined;
    return startedAt === undefined
      ? undefined
      : (this.deps.clock.now() - startedAt) / MS_PER_SECOND;
  }

  public onPromptStart(event: PromptEvent): void {
    if (!this.active) {
      return;
    }
    const key = promptKey(event);
    this.prompts.get(key)?.();
    const data = { ...this.baseData(), ...promptData(event) };
    this.prompts.set(
      key,
      this.deps.clock.setTimer(() => {
        this.prompts.delete(key);
        this.fire('waiting', data);
      }, this.config.promptDelayMs),
    );
  }

  public onPromptEnd(event: PromptEvent): void {
    const key = promptKey(event);
    this.prompts.get(key)?.();
    this.prompts.delete(key);
  }

  /** Resolves when the last notification started by a timer has been sent. */
  public async idle(): Promise<void> {
    await this.lastFire;
  }

  private fire(kind: Kind, data: MessageData): void {
    this.lastFire = this.notify(kind, data);
  }

  private baseData(): MessageData {
    return { cwd: this.cwd, sessionName: this.pi.getSessionName() };
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public mute(value: string): string {
    const minutes = Number(value);
    if (value === '' || !Number.isInteger(minutes) || minutes < 0 || minutes > MUTE_MAX_MINUTES) {
      return `notify: usage /notify mute <minutes 0-${String(MUTE_MAX_MINUTES)}>`;
    }
    this.mutedUntil = minutes === 0 ? undefined : this.deps.clock.now() + minutes * MS_PER_MINUTE;
    return minutes === 0 ? 'notify: unmuted' : `notify: muted for ${String(minutes)} min`;
  }

  private allowed(kind: Kind, durationSec: number | undefined, config: NotifyConfig): boolean {
    return shouldNotify(
      kind,
      {
        now: this.deps.clock.now(),
        enabled: this.enabled,
        mutedUntil: this.mutedUntil,
        focused: this.link.focused,
        lastSent: this.lastSent,
        durationSec,
      },
      config,
    );
  }

  private async notify(kind: Kind, data: MessageData): Promise<void> {
    if (!this.allowed(kind, data.durationSec, this.config)) {
      return;
    }
    this.lastSent[kind] = this.deps.clock.now();
    await this.channels.send(kind, buildMessage(kind, data));
  }

  /** Bypasses rules 3–5 only; `off`, mute and a disabled `done` still apply. */
  public async sendTest(): Promise<ChannelResults | undefined> {
    const relaxed: NotifyConfig = {
      ...this.config,
      minDurationSec: 0,
      rateLimitSec: 0,
      onlyWhenUnfocused: false,
    };
    if (!this.active || !this.allowed('done', undefined, relaxed)) {
      return undefined;
    }
    const message = buildMessage('done', { ...this.baseData(), override: TEST_BODY });
    const result = await this.channels.send('done', message);
    return result;
  }

  public describe(): string {
    return describeState({
      config: this.config,
      env: this.deps.env,
      platform: this.deps.platform,
      now: this.deps.clock.now(),
      active: this.active,
      enabled: this.enabled,
      desktopFailed: this.channels.desktopFailed,
      mutedUntil: this.mutedUntil,
      focused: this.link.focused,
    });
  }
}
