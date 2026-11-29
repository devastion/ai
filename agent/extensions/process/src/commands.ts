import { completeSubcommands } from '@devastion/pi-lib';

import type { ProcessManager } from './manager.ts';

export const DEFAULT_PS_LINES = 40;
const MS_PER_SECOND = 1000;

const SUBCOMMANDS = [
  { value: 'logs', description: 'Show output: logs <name> [n]' },
  { value: 'stop', description: 'Stop: stop <name>|all' },
] as const;

export type PsTarget = {
  readonly manager: ProcessManager | undefined;
  readonly cwd: string;
  /** Said once in `/ps` output, e.g. that the previous session's processes were stopped. */
  readonly note: string | undefined;
};

export type PsResult = { readonly text: string; readonly level: 'info' | 'warning' };

export function psCompletions(
  manager: ProcessManager | undefined,
  prefix: string,
): Array<{ value: string; label: string }> | null {
  const sub = /^(?<cmd>logs|stop)\s+(?<rest>\S*)$/u.exec(prefix)?.groups;
  if (sub === undefined) {
    return completeSubcommands(SUBCOMMANDS, prefix);
  }
  const names = (manager?.running().map((job) => job.name) ?? []).filter((name) =>
    name.startsWith(sub['rest'] ?? ''),
  );
  const all = sub['cmd'] === 'stop' && 'all'.startsWith(sub['rest'] ?? '') ? ['all'] : [];
  const items = [...names, ...all].map((name) => ({
    value: `${sub['cmd'] ?? ''} ${name}`,
    label: name,
  }));
  // oxlint-disable-next-line unicorn/no-null -- pi's completion API uses null for "no items"
  return items.length > 0 ? items : null;
}

async function stopCommand(manager: ProcessManager, target: string): Promise<PsResult> {
  if (target === 'all') {
    const names = manager.running().map((job) => job.name);
    await manager.stopAll(manager.config.stopGraceSec * MS_PER_SECOND);
    return {
      text: names.length === 0 ? 'Nothing is running.' : `Stopped: ${names.join(', ')}`,
      level: 'info',
    };
  }
  const outcome = await manager.stop(target);
  return { text: outcome.text, level: outcome.isError ? 'warning' : 'info' };
}

function listCommand(manager: ProcessManager, target: PsTarget): PsResult {
  const text = manager.list(target.cwd);
  return { text: target.note === undefined ? text : `${target.note}\n${text}`, level: 'info' };
}

function logsCommand(manager: ProcessManager, name: string, count: string | undefined): PsResult {
  const lines = count === undefined ? DEFAULT_PS_LINES : Number(count);
  const outcome = manager.logs({ name, lines, since: 'start' }, false);
  return { text: outcome.text, level: outcome.isError ? 'warning' : 'info' };
}

/** `/ps`, `/ps logs <name> [n]`, `/ps stop <name>|all`. `/ps logs` leaves the agent's cursor alone. */
export async function runPs(args: string, target: PsTarget): Promise<PsResult> {
  const { manager } = target;
  const [sub = '', name, count] = args.trim().split(/\s+/u);
  let result: PsResult = {
    text: 'Usage: /ps | /ps logs <name> [n] | /ps stop <name>|all',
    level: 'warning',
  };
  if (manager === undefined) {
    result = { text: 'process: no session started', level: 'warning' };
  } else if (sub === '') {
    result = listCommand(manager, target);
  } else if (sub === 'logs' && name !== undefined) {
    result = logsCommand(manager, name, count);
  } else if (sub === 'stop' && name !== undefined) {
    result = await stopCommand(manager, name);
  }
  return result;
}
