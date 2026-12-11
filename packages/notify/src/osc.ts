// The terminal escape sequences of the notify extension: OSC 777 notifications and focus reporting (DECSET 1004).

export const FOCUS_REPORTING_ON = '\u001b[?1004h';
export const FOCUS_REPORTING_OFF = '\u001b[?1004l';
export const FOCUS_IN = '\u001b[I';
export const FOCUS_OUT = '\u001b[O';

const MAX_BODY_LENGTH = 200;

/** Control characters would end the sequence early and `;` separates its fields. */
function field(text: string): string {
  return text.replaceAll(/[\p{Cc};]+/gu, ' ').trim();
}

export function notificationSequence(title: string, body: string): string {
  return `\u001b]777;notify;${field(title)};${field(body).slice(0, MAX_BODY_LENGTH)}\u0007`;
}
