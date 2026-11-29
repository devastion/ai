/* oxlint-disable unicorn/no-null -- pi's getArgumentCompletions contract uses null for "no suggestions" */
import { completeSubcommands } from '@devastion/pi-lib';
import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import type { Env, Session } from './env.ts';
import { fullJson } from './render.ts';
import { resolveSchema } from './schemas.ts';
import { deselect, select } from './session.ts';

const SUBCOMMANDS = [
  { value: 'off', description: 'Stop requiring structured output' },
  { value: 'show', description: 'Print a schema as JSON' },
] as const;

function describeAvailable(session: Session): string {
  const { selected } = session;
  const entries = [...session.loaded.schemas.values()];
  if (selected?.source === 'file') {
    entries.push(selected);
  }
  const lines = entries.map(
    (entry) => `${entry === selected ? '* ' : '  '}${entry.name} (${entry.source})`,
  );
  const skipped = session.loaded.skipped.map((item) => `  skipped: ${item}`);
  return [`Selected: ${session.selected?.name ?? 'none'}`, 'Available:', ...lines, ...skipped].join(
    '\n',
  );
}

function show(session: Session, name: string | undefined, ctx: ExtensionCommandContext): void {
  const entry = name === undefined ? session.selected : session.loaded.schemas.get(name);
  if (entry === undefined) {
    const what = name === undefined ? 'no schema selected' : `no schema named ${name}`;
    ctx.ui.notify(`structured-output: ${what}`, 'warning');
  } else {
    ctx.ui.notify(fullJson(entry.schema), 'info');
  }
}

/** `/schema`, `/schema <name|path>`, `/schema off`, `/schema show [name]`. */
export function runSchemaCommand(env: Env, args: string, ctx: ExtensionCommandContext): void {
  const { session } = env;
  const [first = '', second] = args.trim().split(/\s+/u);
  if (first === '') {
    ctx.ui.notify(describeAvailable(session), 'info');
  } else if (first === 'off') {
    deselect(env);
    ctx.ui.notify('structured-output: off', 'info');
  } else if (first === 'show') {
    show(session, second, ctx);
  } else {
    const resolved = resolveSchema(env.deps.fs, first, { loaded: session.loaded, cwd: ctx.cwd });
    if (resolved.ok) {
      select(env, resolved.entry);
      ctx.ui.notify(`structured-output: ${resolved.entry.name} selected`, 'info');
    } else {
      ctx.ui.notify(`structured-output: ${resolved.error}`, 'error');
    }
  }
}

export function completeSchema(
  session: Session,
  prefix: string,
): ReturnType<typeof completeSubcommands> {
  const names = [...session.loaded.schemas.keys()];
  if (prefix.startsWith('show ')) {
    const typed = prefix.slice('show '.length);
    const matches = names
      .filter((name) => name.startsWith(typed))
      .map((name) => ({ value: `show ${name}`, label: name }));
    return matches.length > 0 ? matches : null;
  }
  return completeSubcommands(
    [...SUBCOMMANDS, ...names.map((value) => ({ value, description: 'Require this schema' }))],
    prefix,
  );
}
