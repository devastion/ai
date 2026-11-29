import { clean } from './clean.ts';
import { isPassthrough } from './command.ts';
import type { Config } from './config.ts';
import { DEFAULT_PASS_LINES } from './patterns.ts';

export type Filtered = {
  readonly text: string;
  readonly removedLines: number;
  readonly savedChars: number;
  readonly steps: readonly string[];
  readonly noiseHits: ReadonlyMap<string, number>;
};

/** Lines in the text: a trailing newline ends a line, it does not start one. */
function countLines(text: string): number {
  if (text === '') {
    return 0;
  }
  const count = text.split('\n').length;
  return text.endsWith('\n') ? count - 1 : count;
}

/**
 * Cleans `original` unless the command is pass-through or the gain is below the minimum
 * (output-filter spec §3.2, §3.3). Returns `undefined` when the output stays as it is.
 */
export function filterOutput(
  command: string | undefined,
  original: string,
  config: Config,
): Filtered | undefined {
  if (command !== undefined && isPassthrough(command, config.passthrough)) {
    return undefined;
  }
  const result = clean(original, {
    noise: config.noise,
    keep: config.keep,
    passLines: DEFAULT_PASS_LINES,
  });
  const removedLines = countLines(original) - countLines(result.text);
  const savedChars = original.length - result.text.length;
  if (removedLines < config.minLinesSaved && savedChars < original.length * config.minRatioSaved) {
    return undefined;
  }
  return {
    text: result.text,
    removedLines,
    savedChars,
    steps: result.steps,
    noiseHits: result.noiseHits,
  };
}
