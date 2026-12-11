#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  isJsonObject,
  parseArgs,
  parseJson,
  readJsonObject,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../apps/agents/scripts/cli.ts';
import type {
  JsonObject,
  JsonValue,
  ResolvedAgent,
} from '../apps/agents/scripts/cli.ts';
import { loadAgents } from '../apps/agents/scripts/resolve-config.ts';
import {
  findTmux,
  startTui,
  TUI_SETTINGS,
} from '../tools/harness/src/index.ts';
import type { Tui } from '../tools/harness/src/index.ts';

const USAGE = 'usage: scripts/verify-bin.ts [--agent <name>]... [--all]';
const DIST = join(ROOT, 'apps/agents/dist');
const PATH = '/usr/bin:/bin';
const EXIT_TIMEOUT_MS = 5000;

interface Agent extends ResolvedAgent {
  bin: string;
  shipped: string;
  resources: boolean;
}

let failed = false;
let tmp = '';

function pass(label: string): void {
  process.stdout.write(`PASS ${label}\n`);
}

function skip(label: string): void {
  process.stdout.write(`SKIP ${label}\n`);
}

function fail(label: string, detail = ''): void {
  process.stdout.write(`FAIL ${label}\n`);
  if (detail !== '') {
    process.stdout.write(
      `${detail
        .split('\n')
        .map((line) => `     ${line}`)
        .join('\n')}\n`,
    );
  }
  failed = true;
}

function check(ok: boolean, label: string, detail = ''): void {
  if (ok) {
    pass(label);
  } else {
    fail(label, detail);
  }
}

function newHome(): string {
  return mkdtempSync(join(tmp, 'home.'));
}

function cleanEnv(home: string): NodeJS.ProcessEnv {
  return {
    HOME: home,
    PATH,
    TERM: 'dumb',
    ANTHROPIC_API_KEY: 'dummy-not-a-credential',
    PI_OFFLINE: '1',
  };
}

interface Result {
  ok: boolean;
  stdout: string;
  out: string;
}

function exec(
  bin: string,
  args: ReadonlyArray<string>,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Result {
  const result = spawnSync(bin, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stdout = result.stdout ?? '';
  return {
    ok: result.status === 0,
    stdout,
    out: `${stdout}${result.stderr ?? ''}${result.error ? String(result.error) : ''}`,
  };
}

function rpcSession(bin: string, home: string) {
  const child = spawn(bin, ['--mode', 'rpc'], {
    cwd: home,
    env: cleanEnv(home),
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  child.on('error', () => {});
  interface Waiter {
    test: (message: JsonObject) => boolean;
    resolve: (message: JsonObject | undefined) => void;
    timer: NodeJS.Timeout;
  }
  const waiters: Array<Waiter> = [];
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (data: string) => {
    buffer += data;
    for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      let message: JsonValue;
      try {
        message = parseJson(line);
      } catch {
        continue;
      }
      if (!isJsonObject(message)) {
        continue;
      }
      for (const waiter of waiters.slice()) {
        if (waiter.test(message)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          clearTimeout(waiter.timer);
          waiter.resolve(message);
        }
      }
    }
  });
  const wait = (
    test: Waiter['test'],
    ms: number,
  ): Promise<JsonObject | undefined> =>
    new Promise((resolve) => {
      const waiter: Waiter = {
        test,
        resolve,
        timer: setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) {
            waiters.splice(i, 1);
            resolve(undefined);
          }
        }, ms),
      };
      waiters.push(waiter);
    });
  return {
    state(): Promise<JsonObject | undefined> {
      const answer = wait((message) => message.id === 'state', 15_000);
      child.stdin.write('{"id":"state","type":"get_state"}\n');
      return answer;
    },
    commands(): Promise<JsonObject | undefined> {
      const answer = wait((message) => message.id === 'commands', 15_000);
      child.stdin.write('{"id":"commands","type":"get_commands"}\n');
      return answer;
    },
    close(): Promise<void> {
      if (child.exitCode !== null || child.signalCode !== null) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, EXIT_TIMEOUT_MS);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill();
      });
    },
  };
}

async function rpcThinkingLevel(bin: string, home: string): Promise<string> {
  const session = rpcSession(bin, home);
  const ready = await session.state();
  await session.close();
  if (!ready) {
    return 'rpc session did not start';
  }
  const data = ready.data;
  return isJsonObject(data) ? String(data.thinkingLevel) : String(data);
}

async function verifyBundledResources(agent: Agent): Promise<void> {
  if (!agent.resources) {
    skip(`bundled resources need resources, which ${agent.name} does not ship`);
    return;
  }
  const session = rpcSession(agent.bin, newHome());
  const answer = await session.commands();
  await session.close();
  const data = answer?.data;
  const commands =
    isJsonObject(data) && Array.isArray(data.commands) ? data.commands : [];
  const loaded = new Set(
    commands
      .filter(isJsonObject)
      .map((command) => `${String(command.source)}:${String(command.name)}`),
  );
  const dir = dirname(agent.bin);
  const expected = [
    ...readdirSync(join(dir, 'skills')).map((name) => `skill:skill:${name}`),
    ...readdirSync(join(dir, 'prompts'))
      .filter((file) => file.endsWith('.md'))
      .map((file) => `prompt:${file.slice(0, -'.md'.length)}`),
  ];
  const missing = expected.filter((command) => !loaded.has(command));
  check(
    expected.length > 0 && missing.length === 0,
    `bundled resources: all ${expected.length} skills and prompt templates load`,
    answer ? `missing: ${missing.join(', ')}` : 'rpc session did not start',
  );
  const shadowed = expected.flatMap((command) => {
    const name = command.slice('prompt:'.length);
    return command.startsWith('prompt:') && loaded.has(`extension:${name}`)
      ? [name]
      : [];
  });
  check(
    answer !== undefined && shadowed.length === 0,
    'bundled resources: no prompt template shares a name with an extension command',
    answer ? `shadowed: ${shadowed.join(', ')}` : 'rpc session did not start',
  );
}

function verifySchema(agent: Agent): void {
  const file = join(DIST, agent.name, 'extensions.schema.json');
  if (!existsSync(file)) {
    fail('extensions.schema.json in the output');
    return;
  }
  const schema = readJsonObject(file);
  const properties = isJsonObject(schema.properties) ? schema.properties : {};
  const keys = Object.keys(properties)
    .filter((key) => key !== '$schema')
    .toSorted()
    .join(' ');
  check(
    keys === agent.shipped,
    `extensions.schema.json lists exactly the shipped extensions (${agent.shipped})`,
    `got: ${keys}`,
  );
}

async function verifyBundledSettings(agent: Agent): Promise<void> {
  const copy = join(tmp, `bundled-${agent.name}`);
  run('cp', ['-al', join(DIST, agent.name), copy]);
  rmSync(join(copy, 'defaults/settings.json'));
  writeFileSync(
    join(copy, 'defaults/settings.json'),
    '{"defaultThinkingLevel": "low"}\n',
  );
  const bin = join(copy, agent.name);
  const h = newHome();
  let level = await rpcThinkingLevel(bin, h);
  check(level === 'low', 'bundled settings.json is a settings layer', level);
  mkdirSync(join(h, agent.configDir), { recursive: true });
  writeFileSync(
    join(h, agent.configDir, 'settings.json'),
    '{"defaultThinkingLevel": "high"}\n',
  );
  level = await rpcThinkingLevel(bin, h);
  check(
    level === 'high',
    'user settings.json overrides the bundled one',
    level,
  );
  rmSync(copy, { recursive: true, force: true });
}

const STOCK_FOOTER_CONTEXT = /\d%\/\d/;
const STATUSLINE_CONTEXT = /\bctx\b.*(?:\d%|\?)/;

function showsFooter(screen: string): boolean {
  return STOCK_FOOTER_CONTEXT.test(screen) || STATUSLINE_CONTEXT.test(screen);
}

function startAgentTui(bin: string, home: string, configDir: string): Tui {
  mkdirSync(join(home, configDir), { recursive: true });
  writeFileSync(
    join(home, configDir, 'settings.json'),
    `${JSON.stringify(TUI_SETTINGS)}\n`,
  );
  const project = join(home, 'project');
  mkdirSync(project, { recursive: true });
  return startTui({
    bin,
    cwd: project,
    env: {
      HOME: home,
      PATH,
      TERM: 'xterm-256color',
      ANTHROPIC_API_KEY: 'dummy-not-a-credential',
      PI_OFFLINE: '1',
    },
  });
}

const HOTKEY_LABEL = 'Copy selection or last assistant message';

async function hotkeyLine(
  bin: string,
  home: string,
  configDir: string,
): Promise<string> {
  const tui = startAgentTui(bin, home, configDir);
  try {
    await tui.waitFor(showsFooter);
    tui.send('/hotkeys', 'Enter');
    await tui.waitFor((screen) => screen.includes(HOTKEY_LABEL));
    const line = tui
      .screen()
      .split('\n')
      .find((text) => text.includes(HOTKEY_LABEL));
    return line?.trim() ?? '';
  } finally {
    tui.close();
  }
}

async function verifyBundledKeybindings(agent: Agent): Promise<void> {
  if (findTmux() === undefined) {
    skip('bundled keybindings need tmux, which is not on PATH');
    return;
  }
  const copy = join(tmp, `keybindings-${agent.name}`);
  run('cp', ['-al', join(DIST, agent.name), copy]);
  rmSync(join(copy, 'defaults/keybindings.json'));
  writeFileSync(
    join(copy, 'defaults/keybindings.json'),
    '{"app.message.copy": "ctrl+shift+q"}\n',
  );
  const bin = join(copy, agent.name);
  const h = newHome();
  let line = await hotkeyLine(bin, h, agent.configDir);
  check(
    /ctrl\+shift\+q/i.test(line),
    'bundled keybindings.json is a keybindings layer',
    line,
  );
  writeFileSync(
    join(h, agent.configDir, 'keybindings.json'),
    '{"app.message.copy": "ctrl+shift+y"}\n',
  );
  line = await hotkeyLine(bin, h, agent.configDir);
  check(
    /ctrl\+shift\+y/i.test(line) && !/ctrl\+shift\+q/i.test(line),
    'user keybindings.json overrides the bundled one',
    line,
  );
  rmSync(copy, { recursive: true, force: true });
}

async function verifyInteractiveStartup(agent: Agent): Promise<void> {
  if (findTmux() === undefined) {
    skip('interactive startup needs tmux, which is not on PATH');
    return;
  }
  const tui = startAgentTui(agent.bin, newHome(), agent.configDir);
  try {
    const ready = await tui.waitFor(showsFooter);
    const screen = await tui.settle();
    const errors = screen.split('\n').filter((line) => /^\s*Error:/.test(line));
    check(
      ready && errors.length === 0,
      'interactive startup reaches the editor with no errors',
      ready ? errors.join('\n') : `the editor never showed:\n${screen}`,
    );
  } finally {
    tui.close();
  }
}

function verifyToolSearchEnabled(agent: Agent): void {
  const file = join(DIST, agent.name, 'defaults/settings.json');
  const settings = existsSync(file) ? readJsonObject(file) : {};
  const tools = Array.isArray(settings.defaultTools)
    ? settings.defaultTools
    : [];
  check(
    tools.includes('+tool_search') || tools.includes('tool_search'),
    'bundled settings.json enables tool_search',
    `defaultTools: ${JSON.stringify(settings.defaultTools)}`,
  );
}

function describe(resolved: ResolvedAgent): Agent {
  return {
    ...resolved,
    bin: join(DIST, resolved.name, resolved.name),
    shipped: resolved.extensions
      .flatMap((extension) =>
        extension.configName === undefined ? [] : [extension.configName],
      )
      .toSorted()
      .join(' '),
    resources: resolved.extensions.some(
      (extension) => extension.configName === 'resources',
    ),
  };
}

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function verifyAgent(resolved: ResolvedAgent): Promise<void> {
  const agent = describe(resolved);
  const { name, configDir, bin } = agent;
  process.stdout.write(`\n== ${name}\n`);
  if (!executable(bin)) {
    fail(`${bin} exists (run: vp run build -- --agent ${name})`);
    return;
  }

  const version = exec(bin, ['--version'], tmp, { HOME: tmp, PATH });
  check(
    version.ok,
    version.ok
      ? `--version runs (${version.out.replace(/\n+$/, '').split('\n').at(-1)})`
      : '--version runs',
    version.out,
  );
  const help = exec(bin, ['--help'], tmp, { HOME: tmp, PATH }).stdout;
  check(
    help.split('\n').some((line) => line.startsWith(`${name} - `)),
    `--help names ${name}`,
    help.split('\n').slice(0, 3).join('\n'),
  );
  const pkg = readJsonObject(join(DIST, name, 'package.json'));
  const piConfig = isJsonObject(pkg.piConfig) ? pkg.piConfig : {};
  const branded = [
    String(piConfig.name),
    String(piConfig.configDir),
    Object.keys(isJsonObject(pkg.bin) ? pkg.bin : {}).join(','),
  ].join(' ');
  const expected = `${name} ${configDir} ${name}`;
  check(
    branded === expected,
    `output package.json branded (${expected})`,
    `got: ${branded}`,
  );

  await verifyBundledSettings(agent);
  await verifyInteractiveStartup(agent);
  await verifyBundledKeybindings(agent);
  verifyToolSearchEnabled(agent);
  verifySchema(agent);
  await verifyBundledResources(agent);
}

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      agent: { type: 'string', multiple: true, default: [] },
      all: { type: 'boolean' },
    },
  });
  if (values.all && values.agent.length > 0) {
    throw new ScriptError('--all and --agent exclude each other', 2);
  }
  const { agents } = await loadAgents(values.agent);
  tmp = mkdtempSync(join(tmpdir(), 'verify-bin.'));
  try {
    for (const agent of agents) {
      await verifyAgent(agent);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (!failed) {
    process.stdout.write(
      `\nall checks passed (${agents.map((agent) => agent.name).join(' ')})\n`,
    );
  }
  process.exitCode = failed ? 1 : 0;
}

runMain(main);
