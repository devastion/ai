/** First-word extraction for pass-through commands. Pure (output-filter spec §3.2). */
import { DEFAULT_PASSTHROUGH, GIT_PASSTHROUGH } from './patterns.ts';

const LEADING_CD = /^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/u;
const ASSIGNMENT = /^[A-Za-z_]\w*=\S*$/u;
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

function stripCd(command: string): string {
  let rest = command.trim();
  for (let match = LEADING_CD.exec(rest); match !== null; match = LEADING_CD.exec(rest)) {
    rest = rest.slice(match[0].length);
  }
  return rest;
}

const PREFIX_WORDS = new Set(['env', 'time', 'command']);

function isPrefix(words: readonly string[], index: number): boolean {
  const word = words[index] ?? '';
  const previous = words[index - 1] ?? '';
  // `env -i X=Y cmd` and `time -p cmd`: options directly after the prefix word.
  const option = word.startsWith('-') && PREFIX_WORDS.has(previous);
  return PREFIX_WORDS.has(word) || ASSIGNMENT.test(word) || option;
}

/** The words of the command with `cd … &&`, `env`, `time` and `X=Y` prefixes removed. */
export function normalizeCommand(command: string): string[] {
  const words = stripCd(command)
    .split(/\s+/u)
    .filter((word) => word !== '');
  let index = 0;
  while (index < words.length && isPrefix(words, index)) {
    index += 1;
  }
  return words.slice(index);
}

function gitSubcommand(args: readonly string[]): { name: string; rest: string[] } | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i] ?? '';
    if (GIT_OPTIONS_WITH_VALUE.has(word)) {
      i += 1;
    } else if (!word.startsWith('-')) {
      return { name: word, rest: args.slice(i + 1) };
    }
  }
  return undefined;
}

function basename(word: string): string {
  return word.slice(word.lastIndexOf('/') + 1);
}

/** True when the command's output is data that must not be filtered. */
export function isPassthrough(command: string, extra: readonly string[] = []): boolean {
  const [first, ...args] = normalizeCommand(command);
  if (first === undefined) {
    return false;
  }
  const name = basename(first);
  if (name === 'git') {
    const sub = gitSubcommand(args);
    if (sub === undefined) {
      return false;
    }
    if (sub.name === 'log') {
      return sub.rest.some((arg) => arg === '-p' || arg === '--patch');
    }
    return GIT_PASSTHROUGH.includes(sub.name);
  }
  return DEFAULT_PASSTHROUGH.includes(name) || extra.includes(name);
}
