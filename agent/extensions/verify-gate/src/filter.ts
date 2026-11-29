const DEFAULT_MAX_BYTES = 4096;
const CONTEXT_LINES = 2;
const MAX_LINE_CHARS = 300;
const MIN_DEDUPE_CHARS = 4;
const MARKER_RESERVE_BYTES = 40;

// oxlint-disable-next-line eslint/no-control-regex -- matching the ESC byte is the point
const ANSI = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[@-Z\\-_])/gu;
const MARKER = /error|Error|FAIL|failed|✗|×|Traceback|AssertionError|^E |[\w./\\-]+:\d+:\d+/u;

export function mergeOutput(stdout: string, stderr: string): string {
  return stdout !== '' && stderr !== '' && !stdout.endsWith('\n')
    ? `${stdout}\n${stderr}`
    : stdout + stderr;
}

/** Drops ANSI sequences, and for `\r` progress redraws keeps only the last segment of the line. */
function clean(text: string): string[] {
  const lines = text
    .replaceAll(ANSI, '')
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.split('\r').findLast((part) => part !== '') ?? '');
  while (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}

function omitted(count: number): string {
  return `[… ${String(count)} lines omitted …]`;
}

function shorten(line: string): string {
  return line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line;
}

function selectIndexes(lines: readonly string[], outputLines: number): number[] {
  const keep = new Set<number>();
  for (const [index, line] of lines.entries()) {
    if (MARKER.test(line)) {
      const from = Math.max(0, index - CONTEXT_LINES);
      const to = Math.min(lines.length - 1, index + CONTEXT_LINES);
      for (let i = from; i <= to; i += 1) {
        keep.add(i);
      }
    }
  }
  for (let i = Math.max(0, lines.length - outputLines); i < lines.length; i += 1) {
    keep.add(i);
  }
  return [...keep].toSorted((a, b) => a - b);
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** Keeps the start and the end of `lines` and replaces the middle with a marker. */
function capMiddle(lines: readonly string[], maxBytes: number): string {
  const text = lines.join('\n');
  if (byteLength(text) <= maxBytes) {
    return text;
  }
  const head: string[] = [];
  const tail: string[] = [];
  let used = 0;
  let from = 0;
  let to = lines.length - 1;
  let fromHead = true;
  while (from <= to) {
    const next = (fromHead ? lines[from] : lines[to]) ?? '';
    const cost = byteLength(next) + 1;
    if (used + cost + MARKER_RESERVE_BYTES > maxBytes) {
      break;
    }
    used += cost;
    if (fromHead) {
      head.push(next);
      from += 1;
    } else {
      tail.unshift(next);
      to -= 1;
    }
    fromHead = !fromHead;
  }
  return [...head, omitted(to - from + 1), ...tail].join('\n');
}

/**
 * Reduces a check's output to what the model needs: error lines with two lines of context plus the
 * last `outputLines` lines, without ANSI codes, progress redraws or repeated lines, at most
 * `maxBytes` long.
 */
export function filterOutput(input: {
  readonly output: string;
  readonly outputLines: number;
  readonly maxBytes?: number;
}): string {
  const lines = clean(input.output);
  const picked: string[] = [];
  const seen = new Set<string>();
  let previous = -1;
  for (const index of selectIndexes(lines, input.outputLines)) {
    if (index > previous + 1) {
      picked.push(omitted(index - previous - 1));
    }
    previous = index;
    const line = shorten(lines[index] ?? '');
    const key = line.trim();
    if (key.length < MIN_DEDUPE_CHARS || !seen.has(key)) {
      seen.add(key);
      picked.push(line);
    }
  }
  return capMiddle(picked, input.maxBytes ?? DEFAULT_MAX_BYTES);
}
