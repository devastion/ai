/*
 * Argument rules for the commands plan mode allows. Each rule gets the words after the command
 * name, quotes removed, and returns true when they cannot change anything. GNU-style tools accept
 * abbreviated long options, so `isLong` also matches `--out` for `--output`.
 */

const SHORT_CLUSTER = /^-[^-]/u;
/** `--o` is the shortest abbreviation checked. */
const MIN_LONG = 3;
/** `-C <path>` is two words. */
const GIT_C_WIDTH = 2;

/** Commands that take any arguments and cannot change anything. */
export const ANY_ARGS = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'pwd',
  'which',
  'echo',
  'basename',
  'dirname',
  'realpath',
  'stat',
  'du',
  'cut',
  'tr',
  'diff',
  'grep',
  'jq',
]);

const GIT_READ = new Set([
  'status',
  'log',
  'show',
  'diff',
  'blame',
  'rev-parse',
  'ls-files',
  'ls-tree',
  'grep',
  'describe',
  'shortlog',
  'cat-file',
  'merge-base',
]);
const GIT_BRANCH_FLAGS = new Set(['-a', '-r', '-v', '-vv', '--list', '--show-current']);
const GIT_CONFIG_READ = new Set(['--get', '--get-all', '--get-regexp', '--list', '-l']);
const GIT_CONFIG_WRITE = new Set([
  '--add',
  '--unset',
  '--unset-all',
  '--replace-all',
  '--edit',
  '-e',
  '--remove-section',
  '--rename-section',
]);
const FIND_BLOCKED = new Set([
  '-exec',
  '-execdir',
  '-ok',
  '-okdir',
  '-delete',
  '-fprint',
  '-fprint0',
  '-fprintf',
  '-fls',
]);

function hasShort(arg: string, letters: string): boolean {
  if (!SHORT_CLUSTER.test(arg)) {
    return false;
  }
  for (const letter of arg.slice(1)) {
    if (letters.includes(letter)) {
      return true;
    }
  }
  return false;
}

/** True for `--name` or `--name=value` where `name` abbreviates, or extends, `full` (GNU-style prefixes). */
function isLong(arg: string, full: string): boolean {
  if (!arg.startsWith('--')) {
    return false;
  }
  const name = arg.split('=', 1).join('');
  return name.length >= MIN_LONG && (full.startsWith(name) || name.startsWith(full));
}

function sortOk(args: readonly string[]): boolean {
  return !args.some(
    (arg) => hasShort(arg, 'o') || isLong(arg, '--output') || isLong(arg, '--compress-program'),
  );
}

/** Counts the words that are not options, skipping the value of `-f`, `-s` and `-w`. */
function countOperands(args: readonly string[]): number {
  let count = 0;
  let skip = false;
  for (const arg of args) {
    if (skip) {
      skip = false;
    } else if (arg === '-f' || arg === '-s' || arg === '-w') {
      skip = true;
    } else if (!arg.startsWith('-') || arg === '-') {
      count += 1;
    }
  }
  return count;
}

/** `uniq [OPTION] [INPUT [OUTPUT]]`: a second operand names a file to write. After `--` every word is one. */
function uniqOk(args: readonly string[]): boolean {
  const end = args.indexOf('--');
  const options = end === -1 ? args : args.slice(0, end);
  const after = end === -1 ? 0 : args.length - end - 1;
  return countOperands(options) + after <= 1;
}

function rgOk(args: readonly string[]): boolean {
  return !args.some((arg) => arg.startsWith('--pre') || arg.startsWith('--hostname-bin'));
}

function fdOk(args: readonly string[]): boolean {
  return !args.some((arg) => arg.startsWith('--exec') || hasShort(arg, 'xX'));
}

function yqOk(args: readonly string[]): boolean {
  return !args.some(
    (arg) =>
      hasShort(arg, 'is') ||
      isLong(arg, '--inplace') ||
      isLong(arg, '--in-place') ||
      isLong(arg, '--split-exp'),
  );
}

function gitBranchOk(args: readonly string[]): boolean {
  const listing = args.includes('--list');
  return args.every((arg) => GIT_BRANCH_FLAGS.has(arg) || (listing && !arg.startsWith('-')));
}

function gitConfigOk(args: readonly string[]): boolean {
  return (
    args.some((arg) => GIT_CONFIG_READ.has(arg)) && !args.some((arg) => GIT_CONFIG_WRITE.has(arg))
  );
}

function gitSubcommandOk(sub: string, args: readonly string[]): boolean {
  if (args.some((arg) => isLong(arg, '--output'))) {
    return false;
  }
  switch (sub) {
    case 'branch': {
      return gitBranchOk(args);
    }
    case 'remote': {
      return args.length === 0 || (args.length === 1 && args[0] === '-v');
    }
    case 'stash':
    case 'worktree': {
      return args[0] === 'list';
    }
    case 'config': {
      return gitConfigOk(args);
    }
    case 'grep': {
      return !args.some((arg) => hasShort(arg, 'O') || isLong(arg, '--open-files-in-pager'));
    }
    default: {
      return GIT_READ.has(sub);
    }
  }
}

/** Skips the global options git may get: `-C <path>` and `--no-pager`; any other one is blocked. */
function gitOk(args: readonly string[]): boolean {
  let i = 0;
  while (i < args.length) {
    const arg = args[i] ?? '';
    if (arg === '-C') {
      i += GIT_C_WIDTH;
    } else if (arg === '--no-pager') {
      i += 1;
    } else {
      break;
    }
  }
  const sub = args[i];
  if (sub === undefined || sub.startsWith('-')) {
    return false;
  }
  return gitSubcommandOk(sub, args.slice(i + 1));
}

function versionOnly(args: readonly string[]): boolean {
  return args.length === 1 && args[0] === '--version';
}

function npmOk(args: readonly string[]): boolean {
  return versionOnly(args) || ['ls', 'view', 'outdated', 'why'].includes(args[0] ?? '');
}

function pnpmOk(args: readonly string[]): boolean {
  return versionOnly(args) || ['ls', 'why', 'outdated'].includes(args[0] ?? '');
}

function uvOk(args: readonly string[]): boolean {
  if (versionOnly(args)) {
    return true;
  }
  if (args[0] === 'tree') {
    return args.includes('--frozen');
  }
  return args[0] === 'pip' && args[1] === 'list';
}

const GH_READ: Readonly<Record<string, readonly string[]>> = {
  pr: ['view', 'list', 'diff', 'checks'],
  issue: ['view', 'list'],
  run: ['view', 'list'],
  repo: ['view'],
};

function ghOk(args: readonly string[]): boolean {
  const [group = '', action = ''] = args;
  return (GH_READ[group] ?? []).includes(action);
}

/** Commands whose arguments need a rule; an unquoted `$` or glob in them is never allowed. */
export const RULES: Readonly<Record<string, (args: readonly string[]) => boolean>> = {
  sort: sortOk,
  uniq: uniqOk,
  // `-R` re-runs tree in each directory and writes `00Tree.html` with `-o`/`-H`.
  tree: (args) => !args.some((arg) => hasShort(arg, 'oR')),
  file: (args) => !args.some((arg) => hasShort(arg, 'C') || isLong(arg, '--compile')),
  rg: rgOk,
  find: (args) => !args.some((arg) => FIND_BLOCKED.has(arg)),
  fd: fdOk,
  yq: yqOk,
  git: gitOk,
  node: versionOnly,
  python: versionOnly,
  python3: versionOnly,
  tsc: versionOnly,
  pi: versionOnly,
  npm: npmOk,
  pnpm: pnpmOk,
  uv: uvOk,
  gh: ghOk,
};
