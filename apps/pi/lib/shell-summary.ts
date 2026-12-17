type ShellAction =
  | { kind: 'read'; path: string }
  | { kind: 'list'; path?: string }
  | { kind: 'search'; query?: string; path?: string }
  | { kind: 'run'; command: string };

interface ShellCommandSummary {
  explored: boolean;
  actions: ReadonlyArray<ShellAction>;
}

const CONNECTORS = new Set(['&&', '||', '|', ';']);
const CONTROL_WORDS = new Set([
  'for',
  'while',
  'until',
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'do',
  'done',
  'case',
  'esac',
]);
const FORMATTING = new Set([
  'wc',
  'tr',
  'cut',
  'sort',
  'uniq',
  'column',
  'yes',
  'printf',
  'echo',
  'true',
  'cat',
]);

const VALUE_FLAGS = {
  rg: [
    '-g',
    '--glob',
    '--iglob',
    '-t',
    '--type',
    '--type-add',
    '--type-not',
    '-m',
    '--max-count',
    '-A',
    '-B',
    '-C',
    '--context',
    '--max-depth',
    '-r',
    '--replace',
    '-f',
    '--file',
  ],
  grep: [
    '-m',
    '--max-count',
    '-A',
    '-B',
    '-C',
    '--context',
    '--include',
    '--exclude',
    '--exclude-dir',
    '-f',
    '--file',
  ],
  ag: ['-G', '-g', '--ignore-dir', '--ignore'],
  fd: [
    '-e',
    '--extension',
    '-t',
    '--type',
    '-d',
    '--max-depth',
    '-E',
    '--exclude',
    '-j',
    '--threads',
  ],
  ls: [
    '-I',
    '--ignore',
    '--ignore-glob',
    '-w',
    '--width',
    '--block-size',
    '--color',
    '--sort',
    '--time-style',
    '--time',
  ],
  tree: ['-L', '-P', '-I', '--charset', '--filelimit', '--sort'],
  du: ['-d', '--max-depth', '-B', '--block-size', '--exclude', '--time-style'],
  head: ['-n', '-c'],
  sed: ['-e', '--expression', '-f', '--file'],
  awk: ['-F', '-v', '-f'],
  bat: [
    '--theme',
    '--language',
    '-l',
    '--style',
    '--line-range',
    '-r',
    '--map-syntax',
    '--tabs',
    '--terminal-width',
  ],
  less: [
    '-p',
    '-P',
    '-x',
    '-y',
    '-z',
    '-j',
    '--pattern',
    '--prompt',
    '--tabs',
    '--shift',
    '--jump-target',
  ],
} as const;

function summarizeShellCommand(command: string): ShellCommandSummary {
  const run: ShellCommandSummary = {
    explored: false,
    actions: [{ kind: 'run', command }],
  };
  if (/`|\$\(/u.test(command)) {
    return run;
  }
  const withoutRedirections = stripRedirections(command);
  if (withoutRedirections === undefined) {
    return run;
  }
  const tokens = unwrapShell(shellSplit(withoutRedirections));
  if (
    tokens.some(
      (token) => CONTROL_WORDS.has(token) || /^[(){}&<>]$/u.test(token),
    )
  ) {
    return run;
  }
  const parts = splitOnConnectors(tokens);
  if (parts.some(hasEffects)) {
    return run;
  }
  const kept =
    parts.length > 1
      ? parts.filter((part) => !isFormattingCommand(part))
      : parts;
  const actions: Array<ShellAction> = [];
  let cwd: string | undefined;
  for (const part of kept) {
    if (part[0] === 'cd') {
      cwd = part[1] === undefined ? undefined : joinPaths(cwd, part[1]);
      continue;
    }
    const classified = classify(part);
    if (!classified) {
      return run;
    }
    for (const action of classified) {
      actions.push(
        action.kind === 'read' && cwd
          ? { kind: 'read', path: joinPaths(cwd, action.path) }
          : action,
      );
    }
  }
  if (actions.length === 0) {
    return run;
  }
  return {
    explored: true,
    actions: actions.filter(
      (action, index) => !sameAction(action, actions[index - 1]),
    ),
  };
}

const XARGS_FLAGS = ['-I', '-L', '-n', '-P', '-s', '-E', '-e', '-d'];

const PLAIN_SED =
  /^(?:[\d,$~+!;pdq\s]+|s([^\w\s\\])(?:(?!\1).)*\1(?:(?!\1).)*\1[gpiI\d]*)$/u;

function hasEffects(tokens: ReadonlyArray<string>): boolean {
  const [head = '', ...tail] = tokens;
  const some = (pattern: RegExp) => tail.some((token) => pattern.test(token));
  switch (head.split('/').at(-1)) {
    case 'xargs':
      return hasEffects(skipFlags(tail, XARGS_FLAGS));
    case 'sed': {
      const script =
        flagValue(tail, ['-e', '--expression']) ??
        operands(tail, VALUE_FLAGS.sed)[0] ??
        '';
      return (
        some(/^(?:-[a-z]*[if]|--in-place|--file)/u) ||
        tail.filter((token) => /^(?:-e|--expression)/u.test(token)).length >
          1 ||
        !PLAIN_SED.test(script)
      );
    }
    case 'awk':
      return some(/^-f|^--file|system|getline|[>|]/u);
    case 'rg':
    case 'rga':
      return some(/^--(?:pre|hostname-bin)(?:=|$)/u);
    case 'fd':
      return some(/^(?:-[xX]|--exec(?:-batch)?(?:=.*)?)$/u);
    case 'find':
      return some(/^-(?:exec|execdir|ok|okdir|delete|fprint0?|fprintf|fls)$/u);
    case 'sort':
      return some(/^(?:-[a-zA-Z]*o|--output|--compress-program)/u);
    case 'tree':
      return some(/^-o/u);
    case 'git':
      return some(/^(?:-O|--open-files-in-pager)/u);
    default:
      return false;
  }
}

function classify(
  tokens: ReadonlyArray<string>,
): Array<ShellAction> | undefined {
  const [head = '', ...tail] = tokens;
  const name = head.replaceAll('\\', '/').split('/').at(-1) ?? head;
  switch (name) {
    case 'xargs':
      return classify(skipFlags(tail, XARGS_FLAGS));
    case 'cat':
    case 'more':
      return reads(operands(tail, []));
    case 'bat':
    case 'batcat':
      return reads(operands(tail, VALUE_FLAGS.bat));
    case 'less':
      return reads(
        operands(tail, VALUE_FLAGS.less).filter(
          (token) => !token.startsWith('+'),
        ),
      );
    case 'head':
    case 'tail':
      return reads(operands(tail, VALUE_FLAGS.head));
    case 'nl':
      return reads(operands(tail, ['-s', '-w', '-v', '-i', '-b']));
    case 'sed': {
      const inline = tail.some(
        (token) => token === '-e' || token === '--expression',
      );
      const [script, ...files] = operands(tail, VALUE_FLAGS.sed);
      return reads(inline ? [script ?? '', ...files].filter(Boolean) : files);
    }
    case 'awk': {
      const [, ...files] = operands(tail, VALUE_FLAGS.awk);
      return reads(files);
    }
    case 'ls':
    case 'eza':
    case 'exa':
      return [list(operands(tail, VALUE_FLAGS.ls)[0])];
    case 'tree':
      return [list(operands(tail, VALUE_FLAGS.tree)[0])];
    case 'du':
      return [list(operands(tail, VALUE_FLAGS.du)[0])];
    case 'rg':
    case 'rga': {
      const query = flagValue(tail, ['-e', '--regexp']);
      const [first, second] = operands(tail, [
        ...VALUE_FLAGS.rg,
        '-e',
        '--regexp',
      ]);
      if (tail.includes('--files')) {
        return [list(first)];
      }
      return query !== undefined
        ? [search(query, first)]
        : first === undefined
          ? undefined
          : [search(first, second)];
    }
    case 'grep':
    case 'egrep':
    case 'fgrep':
    case 'ag':
    case 'ack': {
      const flags =
        name === 'ag' || name === 'ack' ? VALUE_FLAGS.ag : VALUE_FLAGS.grep;
      const query = flagValue(tail, ['-e', '--regexp']);
      const [first, second] = operands(tail, [...flags, '-e', '--regexp']);
      return query !== undefined
        ? [search(query, first)]
        : first === undefined
          ? undefined
          : [search(first, second)];
    }
    case 'git': {
      const [sub = '', ...rest] = tail;
      if (sub === 'grep') {
        const [query, path] = operands(rest, [
          '-e',
          '-m',
          '--max-count',
          '-A',
          '-B',
          '-C',
        ]);
        return query === undefined ? undefined : [search(query, path)];
      }
      if (sub === 'ls-files') {
        return [list(operands(rest, ['--exclude', '--exclude-from'])[0])];
      }
      return undefined;
    }
    case 'fd': {
      const [pattern, path] = operands(tail, VALUE_FLAGS.fd);
      return [pattern === undefined ? list(path) : search(pattern, path)];
    }
    case 'find': {
      const path = tail[0]?.startsWith('-') === false ? tail[0] : undefined;
      const query = flagValue(tail, [
        '-name',
        '-iname',
        '-path',
        '-ipath',
        '-regex',
        '-iregex',
      ]);
      return [query === undefined ? list(path) : search(query, path)];
    }
    default:
      return undefined;
  }
}

function reads(paths: ReadonlyArray<string>): Array<ShellAction> | undefined {
  return paths.length === 0
    ? undefined
    : paths.map((path) => ({ kind: 'read', path }));
}

function list(path: string | undefined): ShellAction {
  return path === undefined ? { kind: 'list' } : { kind: 'list', path };
}

function search(query: string, path: string | undefined): ShellAction {
  return path === undefined
    ? { kind: 'search', query }
    : { kind: 'search', query, path };
}

function operands(
  tokens: ReadonlyArray<string>,
  valueFlags: ReadonlyArray<string>,
): Array<string> {
  const result: Array<string> = [];
  let literal = false;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? '';
    if (literal || token === '-') {
      result.push(token);
    } else if (token === '--') {
      literal = true;
    } else if (valueFlags.includes(token)) {
      index += 1;
    } else if (!token.startsWith('-')) {
      result.push(token);
    }
  }
  return result;
}

function skipFlags(
  tokens: ReadonlyArray<string>,
  valueFlags: ReadonlyArray<string>,
): Array<string> {
  let index = 0;
  while (index < tokens.length && tokens[index]?.startsWith('-')) {
    if (tokens[index] === '--') {
      return tokens.slice(index + 1);
    }
    index += valueFlags.includes(tokens[index] ?? '') ? 2 : 1;
  }
  return tokens.slice(index);
}

function flagValue(
  tokens: ReadonlyArray<string>,
  flags: ReadonlyArray<string>,
): string | undefined {
  const index = tokens.findIndex((token) => flags.includes(token));
  return index >= 0 ? tokens[index + 1] : undefined;
}

function isFormattingCommand(tokens: ReadonlyArray<string>): boolean {
  const [head = '', ...tail] = tokens;
  if (FORMATTING.has(head)) {
    return operands(tail, []).length === 0 || head !== 'cat';
  }
  if (head === 'head' || head === 'tail') {
    return operands(tail, VALUE_FLAGS.head).length === 0;
  }
  if (head === 'nl') {
    return operands(tail, ['-s', '-w', '-v', '-i', '-b']).length === 0;
  }
  if (head === 'sed') {
    return (
      classify(tokens) === undefined &&
      !tail.some((token) => token.startsWith('-i'))
    );
  }
  if (head === 'awk') {
    return operands(tail, VALUE_FLAGS.awk).length <= 1;
  }
  return false;
}

function unwrapShell(tokens: ReadonlyArray<string>): Array<string> {
  const shell = tokens[0]?.replaceAll('\\', '/').split('/').at(-1);
  if (
    tokens.length === 3 &&
    (shell === 'bash' || shell === 'sh' || shell === 'zsh') &&
    /^-l?c$/u.test(tokens[1] ?? '')
  ) {
    return unwrapShell(shellSplit(tokens[2] ?? ''));
  }
  return [...tokens];
}

function stripRedirections(command: string): string | undefined {
  let mutates = false;
  const stripped = command.replaceAll(
    /(^|\s)\d*(<|>{1,2})(&?)\s*(\S+)/gu,
    (_, lead: string, op: string, amp: string, target: string) => {
      if (op !== '<' && amp === '' && target !== '/dev/null') {
        mutates = true;
      }
      return lead;
    },
  );
  return mutates ? undefined : stripped;
}

function splitOnConnectors(
  tokens: ReadonlyArray<string>,
): Array<Array<string>> {
  const parts: Array<Array<string>> = [[]];
  for (const token of tokens) {
    if (CONNECTORS.has(token)) {
      parts.push([]);
    } else {
      parts.at(-1)?.push(token);
    }
  }
  return parts.filter((part) => part.length > 0);
}

function joinPaths(base: string | undefined, extra: string): string {
  if (base === undefined || extra.startsWith('/') || extra.startsWith('~')) {
    return extra;
  }
  return `${base.replace(/\/$/u, '')}/${extra.replace(/^\.\//u, '')}`;
}

function sameAction(
  left: ShellAction,
  right: ShellAction | undefined,
): boolean {
  return right !== undefined && JSON.stringify(left) === JSON.stringify(right);
}

function shellSplit(input: string): Array<string> {
  const tokens: Array<string> = [];
  let current = '';
  let quoted = false;
  let quote: "'" | '"' | undefined;
  const flush = () => {
    if (current.length > 0 || quoted) {
      tokens.push(current);
    }
    current = '';
    quoted = false;
  };
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index] ?? '';
    const next = input[index + 1];
    if (quote) {
      if (char === quote) {
        quote = undefined;
      } else if (char === '\\' && quote === '"' && next !== undefined) {
        current += next;
        index += 1;
      } else {
        current += char;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      quoted = true;
    } else if (char === '\\' && next !== undefined) {
      current += next;
      index += 1;
    } else if ((char === '&' || char === '|') && next === char) {
      flush();
      tokens.push(char + char);
      index += 1;
    } else if (char === '&' || char === '<' || char === '>') {
      flush();
      tokens.push(char);
    } else if (char === '|' || char === ';' || char === '\n') {
      flush();
      tokens.push(char === '\n' ? ';' : char);
    } else if (/\s/u.test(char)) {
      flush();
    } else {
      current += char;
    }
  }
  flush();
  return tokens;
}

function actionText(action: ShellAction): string {
  switch (action.kind) {
    case 'read':
      return `Read ${action.path}`;
    case 'list':
      return action.path ? `List ${action.path}` : 'List files';
    case 'search':
      return `Search ${action.query ?? ''}${action.path ? ` in ${action.path}` : ''}`;
    case 'run':
      return action.command;
  }
}

export function describeShellCommand(command: string): string {
  return summarizeShellCommand(command).actions.map(actionText).join(', ');
}
