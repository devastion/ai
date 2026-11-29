/** Matches one ANSI escape sequence: CSI, OSC (BEL or ST terminated) or a two-character escape. */
export const ANSI_PATTERN =
  // oxlint-disable-next-line eslint/no-control-regex -- matching the ESC byte is the point
  /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[@-Z\\-_])/gu;

/** Drops every ANSI escape sequence. */
export function stripAnsi(text: string): string {
  return text.replaceAll(ANSI_PATTERN, '');
}
