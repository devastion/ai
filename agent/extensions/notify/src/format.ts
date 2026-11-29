/** Pure text helpers: sanitising and truncation. */

const TAB = 9;
const LINE_FEED = 10;
const CARRIAGE_RETURN = 13;
const LAST_C0 = 31;
const DELETE = 127;
const FIRST_C1 = 128;
const LAST_C1 = 159;
const SEMICOLON = ';';
const ELLIPSIS = '…';

function isControl(code: number): boolean {
  return code <= LAST_C0 || (code >= DELETE && code <= LAST_C1);
}

function isLineBreak(code: number): boolean {
  return code === TAB || code === LINE_FEED || code === CARRIAGE_RETURN;
}

/**
 * Removes control characters. U+0080–U+009F count too: some terminals read U+009B or U+009D as
 * CSI or OSC. Tab and line breaks become one space, so two joined lines stay apart.
 */
export function stripControl(text: string): string {
  let kept = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? FIRST_C1;
    if (isLineBreak(code)) {
      kept += ' ';
    } else if (!isControl(code)) {
      kept += char;
    }
  }
  return kept;
}

/** Text that is safe inside an OSC sequence: no control characters, no `;` field separator. */
export function sanitizeForTerminal(text: string): string {
  return stripControl(text).replaceAll(SEMICOLON, '');
}

/** Cuts to at most `max` characters, ending in `…` when it cut. */
export function truncate(text: string, max: number): string {
  const chars: string[] = [];
  for (const char of text) {
    chars.push(char);
  }
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}${ELLIPSIS}`;
}

/** First line with text, trimmed. Empty when there is none. */
export function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}
