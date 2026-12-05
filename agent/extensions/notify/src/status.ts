import { desktopCommand, desktopEnabled } from './channels/desktop.ts';
import { resolveSequence } from './channels/terminal.ts';
import { focusLabel } from './focus.ts';
import { KINDS } from './types.ts';
import type { NotifyConfig, Env } from './types.ts';

/** Length of `HH:MM`. */
const CLOCK_CHARS = 5;

export type StatusInput = {
  readonly config: NotifyConfig;
  readonly env: Env;
  readonly platform: string;
  readonly now: number;
  readonly active: boolean;
  readonly enabled: boolean;
  readonly desktopFailed: boolean;
  readonly mutedUntil: number | undefined;
  readonly focused: boolean | undefined;
};

function terminalLine(input: StatusInput): string {
  const { terminal } = input.config;
  const sequence = resolveSequence(terminal, input.env);
  return terminal === 'auto' ? `${sequence} (auto)` : sequence;
}

function desktopLine(input: StatusInput): string {
  if (input.desktopFailed) {
    return 'off (binary missing)';
  }
  if (!desktopEnabled(input.config.desktop, input.env)) {
    return 'off';
  }
  return desktopCommand(input.platform, '', '')?.command ?? 'off (unsupported platform)';
}

function mutedLine(input: StatusInput): string {
  if (input.mutedUntil === undefined || input.mutedUntil <= input.now) {
    return 'no';
  }
  return `until ${new Date(input.mutedUntil).toTimeString().slice(0, CLOCK_CHARS)}`;
}

function headline(input: StatusInput): string {
  if (!input.active) {
    return 'inactive (not a TUI session)';
  }
  return input.enabled ? 'on' : 'off for this session';
}

/** The text of a bare `/notify`. */
export function describeState(input: StatusInput): string {
  const events = KINDS.filter((kind) => input.config.events[kind])
    .map((kind) => (kind === 'subagent-done' ? `${kind} (not wired)` : kind))
    .join(', ');
  return [
    `notify: ${headline(input)}`,
    `  terminal: ${terminalLine(input)}`,
    `  desktop: ${desktopLine(input)}`,
    `  push: ${input.config.ntfy.url === '' ? 'off' : 'ntfy'}`,
    `  events: ${events === '' ? 'none' : events}`,
    `  muted: ${mutedLine(input)}`,
    `  focus: ${focusLabel(input.focused)}`,
  ].join('\n');
}
