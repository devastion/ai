import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { Kind, Message, NotifyConfig, Env } from '../types.ts';
import { desktopCommand, desktopEnabled, DESKTOP_TIMEOUT_MS, isMissingBinary } from './desktop.ts';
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
    const { pi, env, platform, config } = this.deps;
    const command =
      this.desktopFailed || !desktopEnabled(config().desktop, env)
        ? undefined
        : desktopCommand(platform, message.title, message.body);
    if (command === undefined) {
      return;
    }
    try {
      const result = await pi.exec(command.command, [...command.args], {
        timeout: DESKTOP_TIMEOUT_MS,
      });
      this.desktopFailed = isMissingBinary(result);
    } catch {
      this.desktopFailed = true;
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
