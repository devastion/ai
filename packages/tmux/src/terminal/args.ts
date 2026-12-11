const SLUG = /^[A-Za-z0-9_-]{1,40}$/;

const MODIFIERS = /^(?:[CMS]-)+/i;

const CHARACTER = /^\^?[^\p{C}\s]$/u;

const NAMED_KEY =
  /^(?:enter|escape|tab|btab|bspace|space|up|down|left|right|home|end|pageup|pagedown|ppage|npage|ic|dc|insert|delete|f(?:[1-9]|1[0-2])|kp(?:[0-9/*.+-]|enter))$/i;

const SESSION_FORMAT = '#{session_name}\t#{pane_dead}\t#{pane_dead_status}';

export interface NewSession {
  name: string;
  cwd: string;
  width: number;
  height: number;
  command: string | undefined;
}

export function isSlug(value: string): boolean {
  return SLUG.test(value);
}

export function isKeyName(key: string): boolean {
  const base = key.replace(MODIFIERS, '');
  return CHARACTER.test(base) || NAMED_KEY.test(base);
}

export function socketName(app: string, pid: number): string {
  return `${app.replaceAll(/[^A-Za-z0-9_-]/g, '_')}-terminal-${pid}`;
}

function server(socket: string): Array<string> {
  return ['-u', '-L', socket, '-f', '/dev/null'];
}

function target(name: string): string {
  return `=${name}:`;
}

export function newSessionArgs(
  socket: string,
  session: NewSession,
): Array<string> {
  return [
    ...server(socket),
    'new-session',
    '-d',
    '-P',
    '-F',
    '#{socket_path}',
    '-s',
    session.name,
    '-x',
    String(session.width),
    '-y',
    String(session.height),
    '-c',
    session.cwd,
    '-e',
    'PYTHON_BASIC_REPL=1',
    ...(session.command === undefined ? [] : [session.command]),
    ';',
    'set-window-option',
    '-t',
    target(session.name),
    'remain-on-exit',
    'on',
  ];
}

export function sendTextArgs(
  socket: string,
  name: string,
  text: string,
): Array<string> {
  return [...server(socket), 'send-keys', '-t', target(name), '-l', '--', text];
}

export function sendKeysArgs(
  socket: string,
  name: string,
  keys: ReadonlyArray<string>,
): Array<string> {
  return [...server(socket), 'send-keys', '-t', target(name), '--', ...keys];
}

export function captureArgs(
  socket: string,
  name: string,
  lines: number,
): Array<string> {
  return [
    ...server(socket),
    'capture-pane',
    '-p',
    '-J',
    '-t',
    target(name),
    '-S',
    `-${lines}`,
  ];
}

export function killSessionArgs(socket: string, name: string): Array<string> {
  return [...server(socket), 'kill-session', '-t', target(name)];
}

export function listSessionsArgs(socket: string): Array<string> {
  return [...server(socket), 'list-sessions', '-F', SESSION_FORMAT];
}

export function killServerArgs(socket: string): Array<string> {
  return [...server(socket), 'kill-server'];
}

function shellQuote(value: string): string {
  return /^[A-Za-z0-9_.=:/-]+$/.test(value)
    ? value
    : `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

export function attachCommand(socket: string, name: string): string {
  return ['tmux', '-L', socket, 'attach', '-t', target(name)]
    .map(shellQuote)
    .join(' ');
}
