// The shell commands plan mode lets the model run: an allowlist of read-only ones. Conservative on purpose: whatever it
// cannot read with certainty (substitutions, redirects to files, interpreters, flags that write or execute) is refused.

/** Commands that only read, whatever their arguments (flags that write or run programs are listed below). */
const READ_ONLY = new Set([
  'cat',
  'head',
  'tail',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'fd',
  'ls',
  'eza',
  'tree',
  'pwd',
  'echo',
  'printf',
  'wc',
  'sort',
  'uniq',
  'cut',
  'tr',
  'nl',
  'column',
  'diff',
  'file',
  'stat',
  'du',
  'df',
  'basename',
  'dirname',
  'realpath',
  'readlink',
  'which',
  'whereis',
  'type',
  'printenv',
  'uname',
  'whoami',
  'id',
  'date',
  'ps',
  'jq',
  'bat',
]);

/** Per command, the flags that make it write a file or run another program. */
const WRITING_OR_RUNNING_FLAGS = new Map<string, ReadonlySet<string>>([
  ['sort', new Set(['-o', '--output', '--compress-program'])],
  ['tree', new Set(['-o'])],
  ['date', new Set(['-s', '--set'])],
  ['rg', new Set(['--pre', '--pre-glob'])],
  ['fd', new Set(['-x', '-X', '--exec', '--exec-batch'])],
  ['file', new Set(['-C', '--compile'])],
]);

/**
 * Whether `arg` uses one of `flags`: a long flag alone or as `--name=value`, a short flag anywhere in a group of short
 * flags or with an attached value (`-uo`, `-oout.txt`). Conservative: a value that merely contains the letter counts.
 */
function usesFlag(arg: string, flags: ReadonlySet<string>): boolean {
  if (arg.startsWith('--')) {
    return flags.has(arg.split('=')[0] ?? arg);
  }
  if (!arg.startsWith('-')) {
    return false;
  }
  return [...flags].some(
    (flag) => !flag.startsWith('--') && arg.slice(1).includes(flag.slice(1)),
  );
}

const FIND_ACTIONS = new Set([
  '-delete',
  '-exec',
  '-execdir',
  '-ok',
  '-okdir',
  '-fprint',
  '-fprint0',
  '-fprintf',
  '-fls',
]);

const GIT_READ_ONLY = new Set([
  'status',
  'log',
  'diff',
  'show',
  'ls-files',
  'ls-tree',
  'rev-parse',
  'blame',
  'describe',
  'shortlog',
]);

const GIT_LIST_FLAGS = new Set(['-a', '-r', '-v', '-vv', '--list', '--all']);

const PACKAGE_READ_ONLY = new Map<string, ReadonlySet<string>>([
  ['npm', new Set(['ls', 'list', 'view', 'info', 'search', 'outdated'])],
  ['pnpm', new Set(['ls', 'list', 'why', 'outdated'])],
  ['yarn', new Set(['list', 'info', 'why'])],
]);

const VERSION_FLAGS = new Set(['--version', '-v', '-V']);

function isReadOnlyGit(args: ReadonlyArray<string>): boolean {
  const [sub, ...rest] = args;
  if (sub === undefined) {
    return false;
  }
  if (rest.some((a) => a === '--output' || a.startsWith('--output='))) {
    return false;
  }
  if (GIT_READ_ONLY.has(sub)) {
    return true;
  }
  if (sub === 'branch') {
    return rest.every((a) => GIT_LIST_FLAGS.has(a) || a === '--show-current');
  }
  if (sub === 'remote') {
    return rest.length === 0 || (rest.length === 1 && rest[0] === '-v');
  }
  if (sub === 'config') {
    return rest[0] === '--get' || rest[0] === '--list';
  }
  return false;
}

function isReadOnlySegment(segment: string): boolean {
  const [command, ...args] = segment.split(/\s+/).filter((t) => t !== '');
  if (command === undefined) {
    return true;
  }
  if (READ_ONLY.has(command)) {
    const forbidden = WRITING_OR_RUNNING_FLAGS.get(command);
    const writes =
      forbidden !== undefined && args.some((a) => usesFlag(a, forbidden));
    // `uniq input output` writes `output`.
    const uniqWrites =
      command === 'uniq' && args.filter((a) => !a.startsWith('-')).length > 1;
    return !writes && !uniqWrites;
  }
  if (command === 'find') {
    return !args.some((a) => FIND_ACTIONS.has(a));
  }
  if (command === 'git') {
    return isReadOnlyGit(args);
  }
  const packageCommands = PACKAGE_READ_ONLY.get(command);
  if (packageCommands !== undefined) {
    return args[0] !== undefined && packageCommands.has(args[0]);
  }
  if (command === 'node' || command === 'python' || command === 'python3') {
    return args.length === 1 && VERSION_FLAGS.has(args[0] ?? '');
  }
  return false;
}

/** Whether every command in `command` is on the read-only allowlist. */
export function isReadOnlyCommand(command: string): boolean {
  const trimmed = command.trim();
  if (trimmed === '' || /\$\(|`|<\(|>\(|<<|\$\{/.test(trimmed)) {
    return false;
  }
  const withoutHarmlessRedirects = trimmed.replaceAll(
    /\d*>&\d|&?>\s*\/dev\/null|\d>\s*\/dev\/null/g,
    ' ',
  );
  if (withoutHarmlessRedirects.includes('>')) {
    return false;
  }
  return withoutHarmlessRedirects
    .split(/\|\||&&|;|\||&|\n/)
    .every(isReadOnlySegment);
}
