import { isReadOnlyAwk, isReadOnlySed } from './scripts.ts';
import { splitSegments } from './shell.ts';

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

const WRITING_OR_RUNNING_FLAGS = new Map<string, ReadonlySet<string>>([
  ['sort', new Set(['-o', '--output', '--compress-program'])],
  ['tree', new Set(['-o'])],
  ['date', new Set(['-s', '--set'])],
  ['rg', new Set(['--pre', '--pre-glob'])],
  ['fd', new Set(['-x', '-X', '--exec', '--exec-batch'])],
  ['file', new Set(['-C', '--compile'])],
]);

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
  'rev-list',
  'grep',
  'cat-file',
  'for-each-ref',
  'merge-base',
]);

const GIT_SAFE_CONFIG =
  /^[A-Za-z][\w.-]*=(?:true|false|yes|no|on|off|always|never|auto|cat|-?\d+)?$/i;

const GIT_TAG_WRITES = new Set([
  '-d',
  '--delete',
  '-a',
  '--annotate',
  '-s',
  '--sign',
  '-f',
  '--force',
  '-m',
  '--message',
  '-F',
  '--file',
  '-u',
  '--local-user',
  '-e',
  '--edit',
  '-v',
  '--verify',
  '--create-reflog',
]);

const XARGS_VALUE_FLAGS = new Set([
  '-n',
  '-I',
  '-L',
  '-P',
  '-d',
  '-s',
  '-E',
  '-a',
  '--max-args',
  '--max-lines',
  '--max-procs',
  '--max-chars',
  '--delimiter',
  '--arg-file',
  '--eof',
  '--replace',
]);

const VARIABLE = /^[A-Za-z_]\w*$/;

const GIT_LIST_FLAGS = new Set(['-a', '-r', '-v', '-vv', '--list', '--all']);

const PACKAGE_READ_ONLY = new Map<string, ReadonlySet<string>>([
  ['npm', new Set(['ls', 'list', 'view', 'info', 'search', 'outdated'])],
  ['pnpm', new Set(['ls', 'list', 'why', 'outdated'])],
  ['yarn', new Set(['list', 'info', 'why'])],
]);

const VERSION_FLAGS = new Set(['--version', '-v', '-V']);

function withoutGitGlobalFlags(
  args: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const [flag, value] = args;
  if (
    value !== undefined &&
    (flag === '-C' ||
      (flag === '-c' &&
        GIT_SAFE_CONFIG.test(value) &&
        !/fsmonitor/i.test(value)))
  ) {
    return withoutGitGlobalFlags(args.slice(2));
  }
  return args;
}

function opensPager(arg: string): boolean {
  return (
    arg.startsWith('--open-files-in-pager') ||
    (/^-[^-]/.test(arg) && arg.includes('O'))
  );
}

function isTagList(rest: ReadonlyArray<string>): boolean {
  return (
    rest.length === 0 ||
    (rest.some((a) => a === '-l' || a === '--list') &&
      rest.every(
        (a) =>
          !GIT_TAG_WRITES.has(a) &&
          (!/^-[^-]{2,}/.test(a) || /^-n\d+$/.test(a)),
      ))
  );
}

function isReadOnlyGit(args: ReadonlyArray<string>): boolean {
  const [sub, ...rest] = withoutGitGlobalFlags(args);
  if (sub === undefined) {
    return false;
  }
  if (rest.some((a) => a === '--output' || a.startsWith('--output='))) {
    return false;
  }
  if (sub === 'grep' && rest.some(opensPager)) {
    return false;
  }
  if (GIT_READ_ONLY.has(sub)) {
    return true;
  }
  if (sub === 'worktree' || sub === 'stash') {
    return rest[0] === 'list';
  }
  if (sub === 'tag') {
    return isTagList(rest);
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

function takesAnyArguments(command: string | undefined): boolean {
  return (
    command !== undefined &&
    (command === 'cd' ||
      (READ_ONLY.has(command) &&
        !WRITING_OR_RUNNING_FLAGS.has(command) &&
        command !== 'uniq'))
  );
}

function isLoopSafe(words: ReadonlyArray<string>): boolean {
  const body = words[0] === 'do' ? words.slice(1) : words;
  const [command] = body;
  if (command === 'for' || command === 'while' || command === 'done') {
    return true;
  }
  return !body.some((w) => w.includes('$')) || takesAnyArguments(command);
}

function isReadOnlyXargs(args: ReadonlyArray<string>): boolean {
  let i = 0;
  while (args[i]?.startsWith('-') === true) {
    const flag = args[i];
    i += flag === '--' ? 1 : XARGS_VALUE_FLAGS.has(flag ?? '') ? 2 : 1;
    if (flag === '--') {
      break;
    }
  }
  const command = args.slice(i);
  return takesAnyArguments(command[0]) && isReadOnlySegment(command);
}

function isReadLoop(args: ReadonlyArray<string>): boolean {
  const start = args[0]?.startsWith('IFS=') === true ? 1 : 0;
  return args[start] === 'read';
}

function isReadOnlySegment(words: ReadonlyArray<string>): boolean {
  const [command, ...args] = words;
  if (command === undefined) {
    return true;
  }
  if (command === 'cd') {
    return args.length <= 1;
  }
  if (command === 'do') {
    return isReadOnlySegment(args);
  }
  if (command === 'done') {
    return args.length === 0 || args[0]?.startsWith('<') === true;
  }
  if (command === 'for') {
    return VARIABLE.test(args[0] ?? '') && args[1] === 'in';
  }
  if (command === 'while') {
    return isReadLoop(args);
  }
  if (command === 'xargs') {
    return isReadOnlyXargs(args);
  }
  if (command === 'sed') {
    return isReadOnlySed(args);
  }
  if (command === 'awk') {
    return isReadOnlyAwk(args);
  }
  if (READ_ONLY.has(command)) {
    const forbidden = WRITING_OR_RUNNING_FLAGS.get(command);
    const writes =
      forbidden !== undefined && args.some((a) => usesFlag(a, forbidden));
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
  if (/\$['"]/.test(withoutHarmlessRedirects)) {
    return false;
  }
  const segments = splitSegments(withoutHarmlessRedirects);
  if (segments === undefined || !segments.every(isReadOnlySegment)) {
    return false;
  }
  const loops = segments.some(
    ([first]) => first === 'for' || first === 'while',
  );
  return !loops || segments.every(isLoopSafe);
}
