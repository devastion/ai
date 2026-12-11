interface Redirect {
  access: 'read' | 'write';
  target: string;
  pattern?: string;
}

export interface SimpleCommand {
  argv: Array<string>;
  assignments: Array<string>;
  redirects: Array<Redirect>;
  pipedFrom?: SimpleCommand;
  heredocs: Array<string>;
  globs: Map<string, string>;
  tooDeep?: boolean;
}

const MAX_DEPTH = 8;

type Token =
  | { kind: 'word'; value: string; pattern?: string }
  | { kind: 'op'; value: string }
  | { kind: 'heredoc'; body: string };

const OPERATORS = [
  '&>>',
  '<<<',
  '<<-',
  '&&',
  '||',
  '|&',
  ';;',
  '&>',
  '>>',
  '>&',
  '<&',
  '<>',
  '>|',
  '<<',
  ';',
  '|',
  '&',
  '(',
  ')',
  '<',
  '>',
];
const REDIRECTS = new Set([
  '&>>',
  '<<<',
  '<<-',
  '&>',
  '>>',
  '>&',
  '<&',
  '<>',
  '>|',
  '<<',
  '<',
  '>',
]);

function closeParen(src: string, start: number): number {
  let depth = 1;
  let i = start;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      i = end === -1 ? src.length : end + 1;
      continue;
    }
    if (c === '"') {
      i = closeDouble(src, i + 1);
      continue;
    }
    if (c === '(') {
      depth += 1;
    } else if (c === ')') {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
    i += 1;
  }
  return src.length;
}

function closeDouble(src: string, start: number): number {
  let i = start;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '"') {
      return i + 1;
    }
    if (c === '$' && src[i + 1] === '(') {
      i = closeParen(src, i + 2);
      continue;
    }
    i += 1;
  }
  return src.length;
}

function closeBacktick(src: string, start: number): number {
  let i = start;
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === '`') {
      return i + 1;
    }
    i += 1;
  }
  return src.length;
}

function tokenize(src: string, nested: Array<string>): Array<Token> {
  const tokens: Array<Token> = [];
  const heredocs: Array<{ delimiter: string; strip: boolean; at: number }> = [];
  let expectDelimiter: boolean | undefined;
  let word = '';
  let pattern = '';
  let globbed = false;
  let inWord = false;
  let i = 0;

  const quoted = (text: string): void => {
    word += text;
    pattern += text.replaceAll(/[*?[\\]/g, String.raw`\$&`);
    inWord = true;
  };

  const flush = (): void => {
    if (!inWord) {
      return;
    }
    tokens.push({ kind: 'word', value: word, ...(globbed && { pattern }) });
    if (expectDelimiter !== undefined) {
      heredocs.push({
        delimiter: word,
        strip: expectDelimiter,
        at: tokens.length,
      });
      expectDelimiter = undefined;
    }
    word = '';
    pattern = '';
    globbed = false;
    inWord = false;
  };

  const readHeredocs = (): void => {
    let inserted = 0;
    for (const doc of heredocs.splice(0)) {
      const lines: Array<string> = [];
      while (i < src.length) {
        const end = src.indexOf('\n', i);
        const line = src.slice(i, end === -1 ? src.length : end);
        i = end === -1 ? src.length : end + 1;
        if ((doc.strip ? line.replace(/^\t+/, '') : line) === doc.delimiter) {
          break;
        }
        lines.push(line);
      }
      tokens.splice(doc.at + inserted, 0, {
        kind: 'heredoc',
        body: lines.join('\n'),
      });
      inserted += 1;
    }
  };

  while (i < src.length) {
    const c = src[i] ?? '';
    if (c === '\\') {
      if (src[i + 1] !== '\n') {
        quoted(src[i + 1] ?? '');
      }
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end === -1 ? src.length : end;
      quoted(src.slice(i + 1, stop));
      i = stop + 1;
      continue;
    }
    if (c === '"') {
      const end = closeDouble(src, i + 1);
      const body = src.slice(i + 1, src[end - 1] === '"' ? end - 1 : end);
      quoted(readDoubleQuoted(body, nested));
      i = end;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      const arithmetic = src[i + 2] === '(';
      const end = closeParen(src, i + 2);
      if (!arithmetic) {
        nested.push(src.slice(i + 2, end - 1));
      }
      quoted(arithmetic ? '$((…))' : '$(…)');
      i = end;
      continue;
    }
    if (c === '`') {
      const end = closeBacktick(src, i + 1);
      nested.push(src.slice(i + 1, src[end - 1] === '`' ? end - 1 : end));
      quoted('$(…)');
      i = end;
      continue;
    }
    if ((c === '<' || c === '>') && src[i + 1] === '(' && !inWord) {
      const end = closeParen(src, i + 2);
      nested.push(src.slice(i + 2, end - 1));
      quoted(`${c}(…)`);
      i = end;
      continue;
    }
    if (c === '#' && !inWord) {
      const end = src.indexOf('\n', i);
      i = end === -1 ? src.length : end;
      continue;
    }
    if (c === '\n') {
      flush();
      tokens.push({ kind: 'op', value: ';' });
      i += 1;
      readHeredocs();
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      flush();
      i += 1;
      continue;
    }
    const op = OPERATORS.find((candidate) => src.startsWith(candidate, i));
    if (op !== undefined) {
      if (REDIRECTS.has(op) && inWord && /^\d+$/.test(word)) {
        word = '';
        pattern = '';
        inWord = false;
      } else {
        flush();
      }
      tokens.push({ kind: 'op', value: op });
      if (op === '<<' || op === '<<-') {
        expectDelimiter = op === '<<-';
      }
      i += op.length;
      continue;
    }
    word += c;
    pattern += c;
    globbed ||= '*?['.includes(c);
    inWord = true;
    i += 1;
  }
  flush();
  return tokens;
}

function readDoubleQuoted(body: string, nested: Array<string>): string {
  let out = '';
  let i = 0;
  while (i < body.length) {
    const c = body[i] ?? '';
    if (c === '\\' && '$`"\\\n'.includes(body[i + 1] ?? '')) {
      out += body[i + 1] === '\n' ? '' : body[i + 1];
      i += 2;
      continue;
    }
    if (c === '$' && body[i + 1] === '(') {
      const end = closeParen(body, i + 2);
      if (body[i + 2] !== '(') {
        nested.push(body.slice(i + 2, end - 1));
      }
      out += '$(…)';
      i = end;
      continue;
    }
    if (c === '`') {
      const end = closeBacktick(body, i + 1);
      nested.push(body.slice(i + 1, body[end - 1] === '`' ? end - 1 : end));
      out += '$(…)';
      i = end;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
const KEYWORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'do',
  'done',
  'while',
  'until',
  'case',
  'esac',
  '{',
  '}',
  '!',
]);

const DECLARE = new Set(['export', 'declare', 'local', 'readonly', 'typeset']);

type Vars = Map<string, string>;

function substitute(text: string, vars: ReadonlyMap<string, string>): string {
  return text.replaceAll(
    /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g,
    (whole, braced?: string, bare?: string) =>
      vars.get(braced ?? bare ?? '') ?? whole,
  );
}

function assign(assignments: ReadonlyArray<string>, vars: Vars): void {
  for (const assignment of assignments) {
    const [, name = '', append, value = ''] =
      /^([A-Za-z_]\w*)(\+?)=(.*)$/s.exec(assignment) ?? [];
    vars.set(name, `${append ? (vars.get(name) ?? '') : ''}${value}`);
  }
}

function emptyCommand(): SimpleCommand {
  return {
    argv: [],
    assignments: [],
    redirects: [],
    heredocs: [],
    globs: new Map(),
  };
}

function build(tokens: Array<Token>, vars: Vars): Array<SimpleCommand> {
  const commands: Array<SimpleCommand> = [];
  let current = emptyCommand();
  let pipedFrom: SimpleCommand | undefined;
  const end = (pipe: boolean): void => {
    const done =
      current.argv.length > 0 ||
      current.assignments.length > 0 ||
      current.redirects.length > 0;
    if (done) {
      if (pipedFrom) {
        current.pipedFrom = pipedFrom;
      }
      commands.push(current);
    }
    if (current.argv.length === 0) {
      assign(current.assignments, vars);
    } else if (DECLARE.has(current.argv[0] ?? '')) {
      assign(
        current.argv.slice(1).filter((arg) => ASSIGNMENT.test(arg)),
        vars,
      );
    }
    pipedFrom = pipe && done ? current : undefined;
    current = emptyCommand();
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined) {
      continue;
    }
    if (token.kind === 'heredoc') {
      current.heredocs.push(token.body);
      continue;
    }
    if (token.kind === 'word') {
      if (
        current.argv.length === 0 &&
        current.assignments.length === 0 &&
        KEYWORDS.has(token.value)
      ) {
        continue;
      }
      const value = substitute(token.value, vars);
      if (current.argv.length === 0 && ASSIGNMENT.test(value)) {
        current.assignments.push(value);
      } else {
        current.argv.push(value);
        if (token.pattern !== undefined) {
          current.globs.set(value, substitute(token.pattern, vars));
        }
      }
      continue;
    }
    const op = token.value;
    if (op === '|' || op === '|&') {
      end(true);
      continue;
    }
    if (!REDIRECTS.has(op)) {
      end(false);
      continue;
    }
    const next = tokens[i + 1];
    if (next?.kind !== 'word') {
      continue;
    }
    i += 1;
    if (op === '<<' || op === '<<-' || op === '<<<') {
      continue;
    }
    if ((op === '>&' || op === '<&') && /^(\d+|-)$/.test(next.value)) {
      continue;
    }
    current.redirects.push({
      access: op === '<' || op === '<&' ? 'read' : 'write',
      target: substitute(next.value, vars),
      ...(next.pattern !== undefined && {
        pattern: substitute(next.pattern, vars),
      }),
    });
  }
  end(false);
  return commands;
}

export function commandName(argv: ReadonlyArray<string>): string {
  const first = argv[0] ?? '';
  return first.slice(first.lastIndexOf('/') + 1);
}

function skipOptions(
  args: ReadonlyArray<string>,
  withValue: ReadonlySet<string>,
): Array<string> {
  let i = 0;
  while (i < args.length) {
    const arg = args[i] ?? '';
    if (arg === '--') {
      return args.slice(i + 1);
    }
    if (!arg.startsWith('-') || arg === '-') {
      break;
    }
    i += withValue.has(arg) ? 2 : 1;
  }
  return args.slice(i);
}

function stripAssignments(args: ReadonlyArray<string>): Array<string> {
  let i = 0;
  while (i < args.length && ASSIGNMENT.test(args[i] ?? '')) {
    i += 1;
  }
  return args.slice(i);
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish']);

const TMUX_GLOBAL_WITH_VALUE = new Set(['-L', '-S', '-f', '-c', '-T']);

const TMUX_SHELL_COMMANDS = new Map<string, ReadonlySet<string>>([
  ['send-keys', new Set(['-t', '-N'])],
  ['send', new Set(['-t', '-N'])],
  [
    'new-session',
    new Set(['-t', '-s', '-n', '-c', '-e', '-F', '-f', '-x', '-y']),
  ],
  ['new', new Set(['-t', '-s', '-n', '-c', '-e', '-F', '-f', '-x', '-y'])],
  ['new-window', new Set(['-t', '-n', '-c', '-e', '-F'])],
  ['neww', new Set(['-t', '-n', '-c', '-e', '-F'])],
  ['split-window', new Set(['-t', '-c', '-e', '-F', '-l', '-p'])],
  ['splitw', new Set(['-t', '-c', '-e', '-F', '-l', '-p'])],
  ['respawn-pane', new Set(['-t', '-c', '-e'])],
  ['respawnp', new Set(['-t', '-c', '-e'])],
  ['run-shell', new Set(['-t', '-c', '-d'])],
  ['run', new Set(['-t', '-c', '-d'])],
]);

const SSH_WITH_VALUE = new Set([
  '-B',
  '-b',
  '-c',
  '-D',
  '-E',
  '-e',
  '-F',
  '-I',
  '-i',
  '-J',
  '-L',
  '-l',
  '-m',
  '-O',
  '-o',
  '-p',
  '-Q',
  '-R',
  '-S',
  '-W',
  '-w',
]);

const DOCKER_GLOBAL_WITH_VALUE = new Set([
  '-H',
  '--host',
  '-c',
  '--context',
  '--config',
  '-l',
  '--log-level',
]);

const DOCKER_EXEC_WITH_VALUE = new Set([
  '-e',
  '--env',
  '--env-file',
  '-u',
  '--user',
  '-w',
  '--workdir',
  '--detach-keys',
]);

interface Inner {
  argv?: Array<string>;
  scripts?: Array<string>;
}

function inner(cmd: SimpleCommand): Inner | undefined {
  const name = commandName(cmd.argv);
  const args = cmd.argv.slice(1);
  switch (name) {
    case 'sudo':
      return {
        argv: stripAssignments(
          skipOptions(
            args,
            new Set([
              '-u',
              '-g',
              '-h',
              '-C',
              '-D',
              '-p',
              '-r',
              '-t',
              '-U',
              '-T',
            ]),
          ),
        ),
      };
    case 'doas':
      return { argv: skipOptions(args, new Set(['-u', '-C'])) };
    case 'env': {
      const rest = skipOptions(
        args,
        new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
      );
      const split = args.indexOf('-S');
      if (split !== -1 && args[split + 1] !== undefined) {
        return { scripts: [args.slice(split + 1).join(' ')] };
      }
      return { argv: stripAssignments(rest) };
    }
    case 'nohup':
    case 'time':
    case 'command':
    case 'builtin':
    case 'exec':
    case 'unbuffer':
    case 'caffeinate':
      return { argv: skipOptions(args, new Set(['-a', '-w', '-t'])) };
    case 'nice':
      return { argv: skipOptions(args, new Set(['-n', '--adjustment'])) };
    case 'ionice':
      return { argv: skipOptions(args, new Set(['-c', '-n', '-p'])) };
    case 'stdbuf':
      return { argv: skipOptions(args, new Set(['-i', '-o', '-e'])) };
    case 'chrt':
    case 'taskset':
      return { argv: skipOptions(args, new Set(['-p'])).slice(1) };
    case 'watch':
      return {
        scripts: [
          skipOptions(args, new Set(['-n', '--interval', '-d'])).join(' '),
        ],
      };
    case 'timeout':
      return {
        argv: skipOptions(
          args,
          new Set(['-s', '--signal', '-k', '--kill-after']),
        ).slice(1),
      };
    case 'xargs':
      return {
        argv: skipOptions(
          args,
          new Set(['-I', '-n', '-P', '-d', '-L', '-s', '-a', '-E', '-l']),
        ),
      };
    case 'eval':
      return { scripts: [args.join(' ')] };
    case 'ssh': {
      const remote = skipOptions(args, SSH_WITH_VALUE).slice(1);
      return remote.length > 0 ? { scripts: [remote.join(' ')] } : undefined;
    }
    case 'docker':
    case 'podman': {
      const rest = skipOptions(args, DOCKER_GLOBAL_WITH_VALUE);
      const at = rest[0] === 'container' ? 1 : 0;
      return rest[at] === 'exec'
        ? {
            argv: skipOptions(rest.slice(at + 1), DOCKER_EXEC_WITH_VALUE).slice(
              1,
            ),
          }
        : undefined;
    }
    case 'kubectl': {
      const exec = args.indexOf('exec');
      const separator = args.indexOf('--', exec);
      return exec !== -1 && separator !== -1
        ? { argv: args.slice(separator + 1) }
        : undefined;
    }
    case 'tmux': {
      const [subcommand, ...subArgs] = skipOptions(
        args,
        TMUX_GLOBAL_WITH_VALUE,
      );
      const withValue =
        subcommand === undefined
          ? undefined
          : TMUX_SHELL_COMMANDS.get(subcommand);
      if (withValue === undefined) {
        return undefined;
      }
      return { scripts: [skipOptions(subArgs, withValue).join(' ')] };
    }
    case 'find': {
      const scripts: Array<string> = [];
      const argvs: Array<Array<string>> = [];
      for (let i = 0; i < args.length; i += 1) {
        if (['-exec', '-execdir', '-ok', '-okdir'].includes(args[i] ?? '')) {
          const start = i + 1;
          let stop = start;
          while (
            stop < args.length &&
            args[stop] !== ';' &&
            args[stop] !== '+'
          ) {
            stop += 1;
          }
          argvs.push(args.slice(start, stop));
          i = stop;
        }
      }
      return argvs.length > 0
        ? {
            argv: argvs[0],
            scripts: argvs
              .slice(1)
              .map((a) => a.join(' '))
              .concat(scripts),
          }
        : undefined;
    }
    default:
      break;
  }
  if (SHELLS.has(name)) {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i] ?? '';
      if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg) && args[i + 1] !== undefined) {
        return { scripts: [args[i + 1] ?? ''] };
      }
      if (!arg.startsWith('-')) {
        return undefined;
      }
    }
    return { scripts: cmd.heredocs };
  }
  return undefined;
}

function expand(
  cmd: SimpleCommand,
  depth: number,
  out: Array<SimpleCommand>,
  vars: Vars,
): void {
  out.push(cmd);
  const next = inner(cmd);
  if (!next) {
    return;
  }
  if (depth >= MAX_DEPTH) {
    cmd.tooDeep = true;
    return;
  }
  if (next.argv && next.argv.length > 0) {
    expand(
      {
        argv: next.argv,
        assignments: [],
        redirects: [],
        heredocs: cmd.heredocs,
        globs: cmd.globs,
        ...(cmd.pipedFrom && { pipedFrom: cmd.pipedFrom }),
      },
      depth + 1,
      out,
      vars,
    );
  }
  for (const script of next.scripts ?? []) {
    analyze(script, depth + 1, out, new Map(vars));
  }
}

export function analyze(
  script: string,
  depth = 0,
  out: Array<SimpleCommand> = [],
  vars: Vars = new Map(),
): Array<SimpleCommand> {
  const nested: Array<string> = [];
  const commands = build(tokenize(script, nested), vars);
  for (const cmd of commands) {
    expand(cmd, depth, out, vars);
  }
  for (const sub of nested) {
    if (depth < MAX_DEPTH) {
      analyze(sub, depth + 1, out, new Map(vars));
    } else {
      for (const cmd of commands) {
        cmd.tooDeep = true;
      }
    }
  }
  return out;
}
