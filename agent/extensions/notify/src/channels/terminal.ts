import { truncate } from '@devastion/pi-lib';

import { sanitizeForTerminal } from '../format.ts';
import type { Env, TerminalSetting } from '../types.ts';

const ESC = '\u001B';
const BEL = '\u0007';
const BODY_MAX_CHARS = 200;
const OSC9_TERMINALS = new Set(['iTerm.app', 'WezTerm', 'ghostty']);

export type Sequence = Exclude<TerminalSetting, 'auto'>;

/** What `terminal: auto` picks from the environment. Never returns `off`. */
export function pickSequence(env: Env): Exclude<Sequence, 'off'> {
  if (env['KITTY_WINDOW_ID'] !== undefined) {
    return 'osc99';
  }
  const program = env['TERM_PROGRAM'];
  if ((program !== undefined && OSC9_TERMINALS.has(program)) || env['WT_SESSION'] !== undefined) {
    return 'osc9';
  }
  return env['TERM']?.startsWith('foot') === true ? 'osc777' : 'bell';
}

export function resolveSequence(setting: TerminalSetting, env: Env): Sequence {
  return setting === 'auto' ? pickSequence(env) : setting;
}

function rawSequence(sequence: Exclude<Sequence, 'off'>, title: string, body: string): string {
  switch (sequence) {
    case 'osc9': {
      return `${ESC}]9;${title}: ${body}${BEL}`;
    }
    case 'osc777': {
      return `${ESC}]777;notify;${title};${body}${BEL}`;
    }
    case 'osc99': {
      return `${ESC}]99;;${title}: ${body}${ESC}\\`;
    }
    case 'bell': {
      return BEL;
    }
    default: {
      return sequence satisfies never;
    }
  }
}

/**
 * The bytes to write, or `''` for `off`. Title and body lose control characters and `;`, and the
 * body is cut to 200 characters. In tmux the sequence goes through DCS passthrough with every
 * ESC doubled; a bell needs no passthrough, because tmux handles it itself.
 */
export function encode(
  sequence: Sequence,
  text: { readonly title: string; readonly body: string },
  inTmux: boolean,
): string {
  if (sequence === 'off') {
    return '';
  }
  const raw = rawSequence(
    sequence,
    sanitizeForTerminal(text.title),
    truncate(sanitizeForTerminal(text.body), BODY_MAX_CHARS),
  );
  if (!inTmux || sequence === 'bell') {
    return raw;
  }
  return `${ESC}Ptmux;${raw.replaceAll(ESC, ESC + ESC)}${ESC}\\`;
}

export function sendTerminal(write: ((data: string) => void) | undefined, data: string): void {
  if (write !== undefined && data !== '') {
    write(data);
  }
}
