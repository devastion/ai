import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { Kind, Message, NotifyConfig, Env } from '../types.ts';
import {
  clickTarget,
  desktopCommand,
  desktopEnabled,
  DESKTOP_TIMEOUT_MS,
  isMissingBinary,
} from './desktop.ts';
import type { Command } from './desktop.ts';
import { buildRequest, sendNtfy } from './ntfy.ts';
import { encode, resolveSequence } from './terminal.ts';

export type ChannelDeps = {
  readonly pi: ExtensionAPI;
  readonly env: Env;
  readonly platform: string;
  readonly fetch: typeof fetch;
  readonly config: () => NotifyConfig;
  readonly write: (data: string) => void;
};

/**
 * Sends to every enabled channel. A channel that fails says nothing to the UI and does not stop
 * the others.
 */
export class Channels {
  /** Set when the desktop binary is missing; stays set until the session ends. */
  public desktopFailed = false;
  /** `terminal-notifier` is not installed: fall back to `osascript`, which cannot handle clicks. */
  private clickerMissing = false;
  private readonly deps: ChannelDeps;

  public constructor(deps: ChannelDeps) {
    this.deps = deps;
  }

  public async send(kind: Kind, message: Message): Promise<void> {
    this.sendTerminal(message);
    await Promise.all([this.sendDesktop(message), this.sendPush(kind, message)]);
  }

  private sendTerminal(message: Message): void {
    const { env, config, write } = this.deps;
    try {
      const sequence = resolveSequence(config().terminal, env);
      const data = encode(sequence, message, env['TMUX'] !== undefined);
      if (data !== '') {
        write(data);
      }
    } catch {
      // See the class comment.
    }
  }

  private async sendDesktop(message: Message): Promise<void> {
    const { env, platform, config } = this.deps;
    if (this.desktopFailed || !desktopEnabled(config().desktop, env)) {
      return;
    }
    const click = this.clickerMissing ? undefined : clickTarget(env);
    const command = desktopCommand(platform, message.title, message.body, click);
    if (command === undefined) {
      return;
    }
    const missing = await this.exec(command);
    if (missing && command.command === 'terminal-notifier') {
      this.clickerMissing = true;
      await this.sendDesktop(message);
    } else {
      this.desktopFailed = missing;
    }
  }

  /** Resolves to true when the binary is missing or `pi.exec` threw. */
  private async exec(command: Command): Promise<boolean> {
    try {
      const result = await this.deps.pi.exec(command.command, [...command.args], {
        timeout: DESKTOP_TIMEOUT_MS,
      });
      return isMissingBinary(result);
    } catch {
      return true;
    }
  }

  private async sendPush(kind: Kind, message: Message): Promise<void> {
    const { env, config } = this.deps;
    const request = buildRequest({
      ...message,
      url: config().ntfy.url,
      includeSummary: config().ntfy.includeSummary,
      token: env['NOTIFY_NTFY_TOKEN'],
      kind,
    });
    if (request === undefined) {
      return;
    }
    try {
      await sendNtfy(request, this.deps.fetch);
    } catch {
      // See the class comment.
    }
  }
}
