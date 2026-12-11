import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { TerminalOptions } from '../config.ts';
import { attachCommand, isKeyName, isSlug, socketName } from './args.ts';
import { TerminalManager } from './manager.ts';
import type { Screen, SessionInfo, Tmux, WaitResult } from './manager.ts';

type Action = 'start' | 'send' | 'keys' | 'read' | 'wait' | 'list' | 'stop';

const parameters = Type.Object({
  action: Type.Union(
    [
      Type.Literal('start'),
      Type.Literal('send'),
      Type.Literal('keys'),
      Type.Literal('read'),
      Type.Literal('wait'),
      Type.Literal('list'),
      Type.Literal('stop'),
    ],
    {
      description:
        'start: open a session running a program (slug, input); send: type literal text (id, input, enter); keys: press keys such as Enter, C-c, Up (id, keys); read: the screen and scrollback (id, lines); wait: poll the screen until pattern appears (id, pattern); list: every session; stop: end a session (id).',
    },
  ),
  slug: Type.Optional(
    Type.String({
      description:
        'For start: a short name for the program, letters, digits, "_" and "-" (python, gdb, psql).',
    }),
  ),
  input: Type.Optional(
    Type.String({
      description:
        'For start: the program to run, interpreted by the shell (default: a shell). For send: the literal text to type.',
    }),
  ),
  enter: Type.Optional(
    Type.Boolean({ description: 'For send: press Enter after the text.' }),
  ),
  keys: Type.Optional(
    Type.Array(Type.String(), {
      minItems: 1,
      description:
        'For keys: tmux key names, pressed in order: a single character or a named key (Enter, Escape, Tab, BSpace, Space, Up, Down, Left, Right, Home, End, PageUp, PageDown, IC, DC, F1 to F12), each optionally prefixed with C-, M- or S- (C-c, C-d, M-x). Never text: type text with send and input.',
    }),
  ),
  id: Type.Optional(
    Type.String({ description: 'The session id that start returned.' }),
  ),
  pattern: Type.Optional(
    Type.String({ description: 'For wait: a regular expression to wait for.' }),
  ),
  fixed: Type.Optional(
    Type.Boolean({ description: 'For wait: match pattern as a fixed string.' }),
  ),
  timeout: Type.Optional(
    Type.Integer({
      minimum: 1,
      description: 'For wait: seconds before giving up.',
    }),
  ),
  lines: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        'For read and wait: the last N lines of screen and scrollback.',
    }),
  ),
});

interface TerminalDetails {
  action: Action;
  session?: SessionInfo;
  sessions?: Array<SessionInfo>;
  lines?: Array<string>;
  matched?: boolean;
}

function result(text: string, details: TerminalDetails) {
  return { content: [{ type: 'text' as const, text }], details };
}

function required<T>(value: T | undefined, what: string, action: Action): T {
  if (value === undefined || value === '') {
    throw new Error(`terminal: ${action} needs ${what}`);
  }
  return value;
}

function state(session: SessionInfo): string {
  return session.running
    ? `running ${session.command}`
    : `exited (code ${session.exitCode ?? '?'}) ${session.command}`;
}

function screenText(header: string, screen: Screen): string {
  return [`${header}, ${state(screen.session)}`, ...screen.lines].join('\n');
}

function matcher(pattern: string, fixed: boolean): (screen: string) => boolean {
  if (fixed) {
    return (screen) => screen.includes(pattern);
  }
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, 'm');
  } catch (error) {
    throw new Error(
      `terminal: invalid pattern: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return (screen) => regex.test(screen);
}

function waitHeader(id: string, outcome: WaitResult, seconds: number): string {
  if (outcome.matched) {
    return `${id}: pattern found`;
  }
  if (outcome.cancelled) {
    return `${id}: wait cancelled`;
  }
  if (!outcome.session.running) {
    return `${id}: pattern not found before the program exited`;
  }
  return `${id}: pattern not found within ${seconds}s, last screen`;
}

export function registerTerminal(
  pi: ExtensionAPI,
  options: () => TerminalOptions,
  tmux: Tmux,
): void {
  const manager = new TerminalManager(tmux, socketName(APP_NAME, process.pid));
  const watch = (id: string): string =>
    `Watch it: ${attachCommand(manager.socket, id)}`;
  const shutdown = (): void => {
    manager.shutdown();
  };
  process.once('exit', shutdown);
  pi.on('session_shutdown', () => {
    process.off('exit', shutdown);
    shutdown();
  });

  pi.registerTool({
    name: 'terminal',
    label: 'Terminal',
    description:
      'Drives interactive programs (REPLs, debuggers such as gdb or lldb, psql, TUIs) in terminal sessions on a private tmux server. start returns a session id at once; send types text, keys presses keys, read shows the screen, wait polls the screen for a pattern, stop ends the session. Each result for start and list gives the command the user can run to watch. Every session ends with the agent session. start and send are checked by the safety gate like bash.',
    promptSnippet:
      'Drive interactive programs (REPL, debugger, TUI) in a terminal',
    promptGuidelines: [
      'Use terminal (not bash) for programs that need a live terminal: REPLs, debuggers, psql, TUIs. Use process for dev servers and watchers.',
      'With terminal, after start or send, use wait with the prompt or output you expect, then read; tell the user the watch command start returned.',
      'With terminal, run `set pagination off` first in gdb; on macOS prefer lldb to gdb. Stop each session when done.',
    ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const opts = options();
      const lines = Math.min(params.lines ?? opts.readLines, opts.maxReadLines);
      switch (params.action) {
        case 'start': {
          const slug = required(params.slug, 'a slug', 'start');
          if (!isSlug(slug)) {
            throw new Error(
              `terminal: invalid slug "${slug}": use 1 to 40 letters, digits, "_" and "-"`,
            );
          }
          const command =
            params.input?.trim() === '' ? undefined : params.input;
          const session = await manager.start({
            slug,
            command,
            cwd: ctx.cwd,
            width: opts.width,
            height: opts.height,
          });
          return result(
            `terminal ${session.name} started: ${session.command}\n${watch(session.name)}\nWait for its prompt with action "wait" and id "${session.name}"; end it with action "stop".`,
            { action: 'start', session },
          );
        }
        case 'send': {
          const id = required(params.id, 'an id', 'send');
          const text = required(params.input, 'input', 'send');
          await manager.sendText(id, text);
          if (params.enter === true) {
            await manager.sendKeys(id, ['Enter']);
          }
          return result(
            `${id}: sent ${text.length} characters${params.enter === true ? ' and Enter' : ''}`,
            { action: 'send' },
          );
        }
        case 'keys': {
          const id = required(params.id, 'an id', 'keys');
          const keys = required(params.keys, 'keys', 'keys');
          const invalid = keys.filter((key) => !isKeyName(key));
          if (invalid.length > 0) {
            throw new Error(
              `terminal: keys takes only tmux key names (a single character or a named key such as Enter, C-c, Up), not ${invalid.map((key) => JSON.stringify(key)).join(', ')}: type text with action "send" and input`,
            );
          }
          await manager.sendKeys(id, keys);
          return result(`${id}: pressed ${keys.join(' ')}`, { action: 'keys' });
        }
        case 'read': {
          const id = required(params.id, 'an id', 'read');
          const screen = await manager.read(id, lines);
          return result(screenText(id, screen), {
            action: 'read',
            session: screen.session,
            lines: screen.lines,
          });
        }
        case 'wait': {
          const id = required(params.id, 'an id', 'wait');
          const pattern = required(params.pattern, 'a pattern', 'wait');
          const seconds = Math.min(
            params.timeout ?? opts.waitTimeoutSeconds,
            opts.maxWaitSeconds,
          );
          const outcome = await manager.wait({
            name: id,
            matches: matcher(pattern, params.fixed === true),
            timeoutMs: seconds * 1000,
            lines,
            signal,
          });
          return result(screenText(waitHeader(id, outcome, seconds), outcome), {
            action: 'wait',
            session: outcome.session,
            lines: outcome.lines,
            matched: outcome.matched,
          });
        }
        case 'list': {
          const sessions = await manager.list();
          const text =
            sessions.length === 0
              ? 'terminal: no sessions'
              : sessions
                  .map((s) => `${s.name} ${state(s)}\n  ${watch(s.name)}`)
                  .join('\n');
          return result(text, { action: 'list', sessions });
        }
        case 'stop': {
          const id = required(params.id, 'an id', 'stop');
          const session = await manager.stop(id);
          return result(`${id} stopped: ${state(session)}`, {
            action: 'stop',
            session,
          });
        }
      }
    },
  });
}
