import { segments, UNPARSABLE } from '@devastion/pi-lib';

const READ_ONLY_COMMANDS = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'rg',
  'fd',
  'find',
  'pwd',
  'echo',
  'printf',
  'which',
  'whoami',
  'date',
  'stat',
  'file',
  'du',
  'df',
  'tree',
  'diff',
  'sort',
  'uniq',
  'cut',
  'tr',
  'basename',
  'dirname',
  'realpath',
  'jq',
  'sed',
  'true',
  'false',
  'test',
  '[',
  'cd',
]);

const READ_ONLY_GIT = new Set([
  'status',
  'log',
  'diff',
  'show',
  'rev-parse',
  'ls-files',
  'blame',
  'describe',
  'shortlog',
]);

const SAFE_REDIRECTS = /\d*>&\d+|&?\d*>\s*\/dev\/null/gu;
const FIND_WRITES = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fls']);
const SED_WRITES = /^-[a-z]*i|^--in-place/u;
const SORT_WRITES = /^-[a-z]*o|^--output/u;

function wordsOf(segment: string): string[] {
  return segment.split(/\s+/u).filter((word) => word !== '');
}

function argsAreReadOnly(command: string, args: string[]): boolean {
  switch (command) {
    case 'find': {
      return !args.some((arg) => FIND_WRITES.has(arg));
    }
    case 'sed': {
      return !args.some((arg) => SED_WRITES.test(arg));
    }
    case 'sort': {
      return !args.some((arg) => SORT_WRITES.test(arg));
    }
    default: {
      return true;
    }
  }
}

function segmentIsReadOnly(segment: string): boolean {
  if (segment.replaceAll(SAFE_REDIRECTS, '').includes('>')) {
    return false;
  }
  const [command, ...args] = wordsOf(segment);
  if (command === undefined) {
    return true;
  }
  if (command === 'git') {
    const [subcommand] = args;
    return subcommand !== undefined && READ_ONLY_GIT.has(subcommand);
  }
  return READ_ONLY_COMMANDS.has(command) && argsAreReadOnly(command, args);
}

/**
 * True only when every command in `command` is on a short read-only allowlist and nothing
 * redirects output into a file. Anything the heuristics cannot parse counts as mutating.
 */
export function isReadOnlyCommand(command: string): boolean {
  const found = segments(command);
  if (found.includes(UNPARSABLE)) {
    return false;
  }
  return found.every((segment) => segmentIsReadOnly(segment));
}
