/** The cleaning steps 1–6 (output-filter spec §4). Pure: no pi imports, no I/O. */
import { DEFAULT_KEEP, DEFAULT_NOISE, DEFAULT_PASS_LINES } from './patterns.ts';

export type CleanOptions = {
  readonly noise?: readonly RegExp[];
  readonly keep?: readonly RegExp[];
  readonly passLines?: RegExp;
};

export type CleanResult = {
  readonly text: string;
  /** Steps that changed something, in order. */
  readonly steps: readonly string[];
  /** Lines removed by each noise pattern, keyed by pattern source. */
  readonly noiseHits: ReadonlyMap<string, number>;
};

const PASS_RUN_MIN = 10;
const BLANK_RUN_MIN = 3;
// oxlint-disable-next-line eslint/no-control-regex -- matching escape sequences is the point
const ANSI = /\u001B\[[0-?]*[ -/]*[@-~]|\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/gu;

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function stripAnsi(text: string): string {
  return text.replaceAll(ANSI, '');
}

/**
 * The final state of a progress line. A protected segment that a later `\r` overwrote is kept
 * as a line of its own, so the carriage-return step never hides an error.
 */
function finalCarriageReturnState(line: string, keep: readonly RegExp[]): string[] {
  const segments = line.replace(/\r+$/u, '').split('\r');
  const last = segments.pop() ?? '';
  return [...segments.filter((segment) => keep.some((re) => re.test(segment))), last];
}

function removeNoise(
  lines: readonly string[],
  noise: readonly RegExp[],
  keep: readonly RegExp[],
  hits: Map<string, number>,
): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const pattern = keep.some((re) => re.test(line))
      ? undefined
      : noise.find((re) => re.test(line));
    if (pattern === undefined) {
      out.push(line);
    } else {
      hits.set(pattern.source, (hits.get(pattern.source) ?? 0) + 1);
    }
  }
  return out;
}

function collapsePassing(
  lines: readonly string[],
  passLines: RegExp,
  keep: readonly RegExp[],
): string[] {
  const out: string[] = [];
  let run: string[] = [];
  function flush(): void {
    if (run.length < PASS_RUN_MIN) {
      out.push(...run);
    } else {
      out.push(`[output-filter: ${String(run.length)} passing lines hidden]`);
    }
    run = [];
  }
  for (const line of lines) {
    if (passLines.test(line) && !keep.some((re) => re.test(line))) {
      run.push(line);
    } else {
      flush();
      out.push(line);
    }
  }
  flush();
  return out;
}

function collapseRepeats(lines: readonly string[]): string[] {
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    let end = index + 1;
    // Blank lines are left to step 6.
    while (!isBlank(line) && end < lines.length && lines[end] === line) {
      end += 1;
    }
    const count = end - index;
    out.push(count > 1 ? `${line} (×${String(count)})` : line);
    index = end;
  }
  return out;
}

function collapseBlanks(lines: readonly string[]): string[] {
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    if (isBlank(lines[index] ?? '')) {
      let end = index;
      while (end < lines.length && isBlank(lines[end] ?? '')) {
        end += 1;
      }
      const run = lines.slice(index, end);
      out.push(...(run.length >= BLANK_RUN_MIN ? [''] : run));
      index = end;
    } else {
      out.push(lines[index] ?? '');
      index += 1;
    }
  }
  return out;
}

/** Cleans tool output. A line matching `keep` is never removed by steps 3 and 4. */
export function clean(input: string, options: CleanOptions = {}): CleanResult {
  const noise = options.noise ?? DEFAULT_NOISE;
  const keep = options.keep ?? DEFAULT_KEEP;
  const passLines = options.passLines ?? DEFAULT_PASS_LINES;
  const steps: string[] = [];
  const noiseHits = new Map<string, number>();
  function record(name: string, before: string, after: string): void {
    if (before !== after) {
      steps.push(name);
    }
  }

  const noAnsi = stripAnsi(input);
  record('ansi', input, noAnsi);

  const lines = noAnsi.split('\n');
  const finals = lines.flatMap((line) => finalCarriageReturnState(line, keep));
  record('carriage returns', lines.join('\n'), finals.join('\n'));

  const denoised = removeNoise(finals, noise, keep, noiseHits);
  record('noise', finals.join('\n'), denoised.join('\n'));

  const passing = collapsePassing(denoised, passLines, keep);
  record('passing lines', denoised.join('\n'), passing.join('\n'));

  const repeated = collapseRepeats(passing);
  record('repeats', passing.join('\n'), repeated.join('\n'));

  const spaced = collapseBlanks(repeated);
  record('blank lines', repeated.join('\n'), spaced.join('\n'));

  return { text: spaced.join('\n'), steps, noiseHits };
}
