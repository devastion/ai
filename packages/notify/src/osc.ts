export const FOCUS_REPORTING_ON = '\u001b[?1004h';
export const FOCUS_REPORTING_OFF = '\u001b[?1004l';
export const FOCUS_IN = '\u001b[I';
export const FOCUS_OUT = '\u001b[O';

const MAX_BODY_LENGTH = 200;

function field(text: string): string {
  return text.replaceAll(/[\p{Cc};]+/gu, ' ').trim();
}

export function notificationSequence(title: string, body: string): string {
  return `\u001b]777;notify;${field(title)};${field(body).slice(0, MAX_BODY_LENGTH)}\u0007`;
}

/**
 * Wraps a sequence in tmux's DCS passthrough, which tmux forwards to the outer terminal when the pane's
 * `allow-passthrough` is on; tmux drops a bare OSC 777.
 */
export function tmuxPassthrough(sequence: string): string {
  return `\u001bPtmux;${sequence.replaceAll('\u001b', '\u001b\u001b')}\u001b\\`;
}
