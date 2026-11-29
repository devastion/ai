/* oxlint-disable typescript/prefer-readonly-parameter-types, unicorn/no-null -- pi's context type is a mutable platform type; getArgumentCompletions returns null for "no suggestions" */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { AutocompleteItem } from '@earendil-works/pi-tui';

import type { Connection, SshSession } from './session.ts';

const USAGE = 'usage: /ssh | /ssh connect <[user@]host[:path]> | /ssh disconnect';
const SUBCOMMANDS = ['connect', 'disconnect'];

export function formatState(connection: Connection): string {
  const { state } = connection;
  const missing = ['rg', 'file'].filter((name) => !state.tools.includes(name));
  const lines = [
    `ssh: connected to ${connection.target}`,
    `path: ${state.path}`,
    `os: ${state.os}`,
    `since: ${new Date(state.since).toISOString()}`,
  ];
  if (missing.length > 0) {
    lines.push(`missing optional tools: ${missing.join(', ')}`);
  }
  return lines.join('\n');
}

/** Handles `/ssh`, `/ssh connect <target>` and `/ssh disconnect`. */
export async function runSshCommand(
  session: SshSession,
  args: string,
  ctx: ExtensionContext,
): Promise<void> {
  const [subcommand = '', ...rest] = args.trim().split(/\s+/u);
  const { connection } = session;
  const [target] = rest;
  if (subcommand === '') {
    ctx.ui.notify(
      connection === undefined ? 'ssh: not connected' : formatState(connection),
      'info',
    );
  } else if (subcommand === 'connect' && rest.length === 1 && target !== undefined) {
    await session.connect(target, ctx);
  } else if (subcommand === 'disconnect' && rest.length === 0) {
    const was = connection !== undefined;
    await session.disconnect(ctx, true);
    ctx.ui.notify(was ? 'ssh: disconnected; tools run locally' : 'ssh: not connected', 'info');
  } else {
    ctx.ui.notify(USAGE, 'warning');
  }
}

/** Subcommands first, then `Host` entries from the ssh config after `connect `. */
export async function completeSshArguments(
  prefix: string,
  readHosts: () => Promise<string[]>,
): Promise<AutocompleteItem[] | null> {
  const hostPrefix = /^connect\s+(?<host>\S*)$/u.exec(prefix)?.groups?.['host'];
  if (hostPrefix !== undefined) {
    const known = await readHosts();
    const hosts = known.filter((host) => host.startsWith(hostPrefix));
    return hosts.length > 0
      ? hosts.map((host) => ({ value: `connect ${host}`, label: host }))
      : null;
  }
  const words = SUBCOMMANDS.filter((word) => word.startsWith(prefix));
  return /\s/u.test(prefix) || words.length === 0
    ? null
    : words.map((word) => ({ value: word, label: word }));
}
