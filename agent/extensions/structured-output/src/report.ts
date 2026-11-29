import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Env } from './env.ts';

/** Notifies the user; without a UI the notice goes to stderr, because `notify` is then a no-op. */
export function report(
  env: Env,
  ctx: ExtensionContext,
  message: string,
  type: 'info' | 'warning' | 'error',
): void {
  ctx.ui.notify(message, type);
  if (!ctx.hasUI) {
    env.deps.stderr(`${message}\n`);
  }
}
