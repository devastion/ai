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
  readonly write: (data: string) => boolean;
};

const HTTP_SUCCESS_MIN = 200;
const HTTP_SUCCESS_MAX = 300;

export type ChannelResults = { terminal: string; desktop: string; ntfy: string };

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

  public async send(kind: Kind, message: Message): Promise<ChannelResults> {
    const terminal = this.sendTerminal(message);
    const [desktop, ntfy] = await Promise.all([
      this.sendDesktop(message),
      this.sendPush(kind, message),
    ]);
    return { terminal, desktop, ntfy };
  }

  private sendTerminal(message: Message): string {
    const { env, config, write } = this.deps;
    try {
      const sequence = resolveSequence(config().terminal, env);
      const data = encode(sequence, message, env['TMUX'] !== undefined);
      if (data !== '') {
        return write(data)
          ? 'write attempted (terminal support not verified)'
          : 'unavailable (terminal not captured)';
      }
      return 'off';
    } catch {
      return 'write failed';
    }
  }

  private async sendDesktop(message: Message): Promise<string> {
    const { env, platform, config } = this.deps;
    if (this.desktopFailed) {
      return 'unavailable (binary missing or execution failed)';
    }
    if (!desktopEnabled(config().desktop, env)) {
      return 'off';
    }
    const click = this.clickerMissing ? undefined : clickTarget(env);
    const command = desktopCommand(platform, message.title, message.body, click);
    if (command === undefined) {
      return 'unsupported platform';
    }
    const result = await this.exec(command);
    if (result === 'missing' && command.command === 'terminal-notifier') {
      this.clickerMissing = true;
      return this.sendDesktop(message);
    }
    this.desktopFailed = result === 'missing';
    return result === 'ok'
      ? 'command succeeded (display not verified)'
      : `command failed (${result})`;
  }

  private async exec(command: Command): Promise<'ok' | 'missing' | 'nonzero exit'> {
    try {
      const result = await this.deps.pi.exec(command.command, [...command.args], {
        timeout: DESKTOP_TIMEOUT_MS,
      });
      if (isMissingBinary(result)) {
        return 'missing';
      }
      return result.code === 0 ? 'ok' : 'nonzero exit';
    } catch {
      return 'missing';
    }
  }

  private async sendPush(kind: Kind, message: Message): Promise<string> {
    const { env, config } = this.deps;
    const request = buildRequest({
      ...message,
      url: config().ntfy.url,
      includeSummary: config().ntfy.includeSummary,
      token: env['NOTIFY_NTFY_TOKEN'],
      kind,
    });
    if (request === undefined) {
      return config().ntfy.url === '' ? 'off (no URL configured)' : 'invalid URL';
    }
    try {
      const status = await sendNtfy(request, this.deps.fetch);
      return status >= HTTP_SUCCESS_MIN && status < HTTP_SUCCESS_MAX
        ? `server accepted (HTTP ${String(status)}; delivery not verified)`
        : `server rejected (HTTP ${String(status)})`;
    } catch {
      return 'request failed (network error or timeout)';
    }
  }
}
