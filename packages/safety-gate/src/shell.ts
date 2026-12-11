// A small POSIX shell reader for the safety gate: splits a command line into simple commands (argv after quote removal,
// redirections, pipeline neighbour) and recurses into command substitutions, `bash -c`, `eval`, heredocs fed to a shell,
// `find -exec` and wrappers such as `sudo`, `env`, `xargs` and `timeout`. It does not expand variables or globs: rules
// see the words as written. Unbalanced quotes are read to the end of the input.

export interface Redirect {
  access: 'read' | 'write';
  target: string;
}

export interface SimpleCommand {
  /** Words after quote removal; leading `NAME=value` assignments are in `assignments`. */
  argv: Array<string>;
  assignments: Array<string>;
  redirects: Array<Redirect>;
  /** The command whose output this one reads through a pipe. */
  pipedFrom?: SimpleCommand;
  /** Heredoc bodies fed to this command. */
  heredocs: Array<string>;
  /** Runs commands nested deeper than the reader follows, so they went unchecked. */
  tooDeep?: boolean;
}

const MAX_DEPTH = 8;

type Token =
  | { kind: 'word'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'heredoc'; body: string };

// Longest first, so `&&` wins over `&` and `>>` over `>`.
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

/** Index just past the `)` closing a group opened before `start`, skipping quoted text. */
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

/** Index just past the `"` closing a double-quoted string that starts at `start`. */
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
  let inWord = false;
  let i = 0;

  const flush = (): void => {
    if (!inWord) {
      return;
    }
    tokens.push({ kind: 'word', value: word });
    if (expectDelimiter !== undefined) {
      heredocs.push({
        delimiter: word,
        strip: expectDelimiter,
        at: tokens.length,
      });
      expectDelimiter = undefined;
    }
    word = '';
    inWord = false;
  };

  // At a newline: read the bodies of the heredocs opened on the line that ended.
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
        word += src[i + 1] ?? '';
        inWord = true;
      }
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end === -1 ? src.length : end;
      word += src.slice(i + 1, stop);
      inWord = true;
      i = stop + 1;
      continue;
    }
    if (c === '"') {
      const end = closeDouble(src, i + 1);
      const body = src.slice(i + 1, src[end - 1] === '"' ? end - 1 : end);
      word += readDoubleQuoted(body, nested);
      inWord = true;
      i = end;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      const arithmetic = src[i + 2] === '(';
      const end = closeParen(src, i + 2);
      if (!arithmetic) {
        nested.push(src.slice(i + 2, end - 1));
      }
      word += arithmetic ? '$((…))' : '$(…)';
      inWord = true;
      i = end;
      continue;
    }
    if (c === '`') {
      const end = closeBacktick(src, i + 1);
      nested.push(src.slice(i + 1, src[end - 1] === '`' ? end - 1 : end));
      word += '$(…)';
      inWord = true;
      i = end;
      continue;
    }
    if ((c === '<' || c === '>') && src[i + 1] === '(' && !inWord) {
      const end = closeParen(src, i + 2);
      nested.push(src.slice(i + 2, end - 1));
      word += `${c}(…)`;
      inWord = true;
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
        // A file descriptor prefix, as in 2>file.
        word = '';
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
    inWord = true;
    i += 1;
  }
  flush();
  return tokens;
}

/** The text of a double-quoted string after quote removal; command substitutions go to `nested`. */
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
// Reserved words that may start a command without being its name, as in `then rm -rf x` or `! git push -f`.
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

function build(tokens: Array<Token>): Array<SimpleCommand> {
  const commands: Array<SimpleCommand> = [];
  let current: SimpleCommand = {
    argv: [],
    assignments: [],
    redirects: [],
    heredocs: [],
  };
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
    pipedFrom = pipe && done ? current : undefined;
    current = { argv: [], assignments: [], redirects: [], heredocs: [] };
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
      if (current.argv.length === 0 && ASSIGNMENT.test(token.value)) {
        current.assignments.push(token.value);
      } else {
        current.argv.push(token.value);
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
      target: next.value,
    });
  }
  end(false);
  return commands;
}

export function commandName(argv: ReadonlyArray<string>): string {
  const first = argv[0] ?? '';
  return first.slice(first.lastIndexOf('/') + 1);
}

/** Skips options of a wrapper: `withValue` options take the next word (or an attached value). */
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

interface Inner {
  argv?: Array<string>;
  scripts?: Array<string>;
}

/** The commands a wrapper or shell runs: an argv to check as a command, or scripts to parse. */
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
        ...(cmd.pipedFrom && { pipedFrom: cmd.pipedFrom }),
      },
      depth + 1,
      out,
    );
  }
  for (const script of next.scripts ?? []) {
    analyze(script, depth + 1, out);
  }
}

/** Every simple command the script runs, nested ones included, in reading order. */
export function analyze(
  script: string,
  depth = 0,
  out: Array<SimpleCommand> = [],
): Array<SimpleCommand> {
  const nested: Array<string> = [];
  const commands = build(tokenize(script, nested));
  for (const cmd of commands) {
    expand(cmd, depth, out);
  }
  for (const sub of nested) {
    if (depth < MAX_DEPTH) {
      analyze(sub, depth + 1, out);
    } else {
      for (const cmd of commands) {
        cmd.tooDeep = true;
      }
    }
  }
  return out;
}
