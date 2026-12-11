#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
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
import { schemaAccepts } from '../apps/agents/scripts/gen-extensions-schema.ts';
import { loadAgents } from '../apps/agents/scripts/resolve-config.ts';
import {
  findTmux,
  startTui,
  TUI_SETTINGS,
} from '../tools/harness/src/index.ts';

const USAGE = 'usage: scripts/verify-bin.ts [--agent <name>]... [--all]';
const DIST = join(ROOT, 'apps/agents/dist');
const PATH = '/usr/bin:/bin';

interface Agent extends ResolvedAgent {
  bin: string;
  shipped: string;
  hello: boolean;
  resources: boolean;
  greeting: string;
  greetingSource: string;
}

interface Dirs {
  config: string;
  data: string;
  state: string;
  cache: string;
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

function mode(path: string): string {
  return (statSync(path).mode & 0o777).toString(8);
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

function runIn(
  agent: Agent,
  dir: string,
  home: string,
  vars: NodeJS.ProcessEnv,
  args: ReadonlyArray<string>,
): Result {
  return exec(agent.bin, args, dir, { ...cleanEnv(home), ...vars });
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
    notified(text: string, ms: number): Promise<JsonObject | undefined> {
      return wait(
        (message) =>
          message.type === 'extension_ui_request' &&
          message.method === 'notify' &&
          String(message.message).includes(text),
        ms,
      );
    },
    close(): void {
      child.kill();
    },
  };
}

async function rpcThinkingLevel(bin: string, home: string): Promise<string> {
  const session = rpcSession(bin, home);
  const ready = await session.state();
  session.close();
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
  session.close();
  const data = answer?.data;
  const commands =
    isJsonObject(data) && Array.isArray(data.commands) ? data.commands : [];
  const loaded = new Set(
    commands
      .filter(isJsonObject)
      .map((command) => `${String(command.source)}:${String(command.name)}`),
  );
  // `scripts/build-bin.ts` copies skills/ and prompts/ beside the binary.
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
  // An extension command runs instead of a prompt template of the same name.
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

async function checkLiveReload(agent: Agent, home: string): Promise<void> {
  const session = rpcSession(agent.bin, home);
  if (!(await session.state())) {
    fail('rpc session did not start');
    session.close();
    return;
  }
  const dir = join(home, agent.configDir);
  const file = join(dir, 'extensions.json');
  rmSync(file, { force: true });
  const cases: Array<[string, string, (body: string) => void]> = [
    ['create', 'LiveCreate', (body) => writeFileSync(file, body)],
    ['write', 'LiveWrite', (body) => writeFileSync(file, body)],
    [
      'atomic replace',
      'LiveAtomic',
      (body) => {
        writeFileSync(join(dir, '.extensions.json.tmp'), body);
        renameSync(join(dir, '.extensions.json.tmp'), file);
      },
    ],
  ];
  for (const [label, greeting, write] of cases) {
    const started = Date.now();
    const seen = session.notified(`"${greeting}"`, 2000);
    mkdirSync(dir, { recursive: true });
    write(JSON.stringify({ 'hello-world': { greeting } }));
    if (await seen) {
      pass(`live reload: ${label} (${Date.now() - started} ms)`);
    } else {
      fail(`live reload: ${label} (no notification within 2 s)`);
    }
  }
  session.close();
}

function files(dir: string): Array<string> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

function checkCase(
  agent: Agent,
  label: string,
  dirs: Dirs,
  home: string,
  vars: NodeJS.ProcessEnv = {},
): void {
  const result = runIn(agent, home, home, vars, ['--print', '/hello paths']);
  if (!result.ok) {
    fail(`${label}: /hello paths exits 0`, result.out);
    return;
  }
  const expected = [
    `config: ${dirs.config}`,
    `data: ${dirs.data}`,
    `state: ${dirs.state}`,
    `cache: ${dirs.cache}`,
    `extension: ${dirs.data}/extensions/hello-world`,
  ];
  const matching = result.out
    .split('\n')
    .filter((line) => expected.includes(line)).length;
  check(
    matching === expected.length,
    `${label}: resolved directories`,
    `expected:\n${expected.join('\n')}\ngot:\n${result.out}`,
  );
  check(
    existsSync(join(dirs.data, 'extensions/hello-world/greetings.json')),
    `${label}: greetings.json in <data>/extensions/hello-world`,
  );
  const roots = [dirs.config, dirs.data, dirs.state, dirs.cache];
  const stray = files(home).filter(
    (file) => !roots.some((root) => file.startsWith(`${root}/`)),
  );
  check(
    stray.length === 0,
    `${label}: files only in the resolved directories`,
    stray.join('\n'),
  );
  const forbidden = [join(home, agent.configDir, 'agent'), join(home, '.pi')];
  check(
    !forbidden.some((path) => existsSync(path)),
    `${label}: no ~/${agent.configDir}/agent, no ~/.pi`,
    forbidden.filter((path) => existsSync(path)).join('\n'),
  );
}

function expect(label: string, out: string, ...patterns: Array<string>): void {
  const lines = out.split('\n');
  for (const pattern of patterns) {
    if (pattern.startsWith('~')) {
      if (!out.includes(pattern.slice(1))) {
        fail(label, `missing: ${pattern.slice(1)}\ngot:\n${out}`);
        return;
      }
    } else if (!lines.includes(pattern)) {
      fail(label, `missing line: ${pattern}\ngot:\n${out}`);
      return;
    }
  }
  pass(label);
}

async function verifyExtensionsJson(agent: Agent): Promise<void> {
  const { name, configDir, greeting, greetingSource } = agent;
  const print = (
    home: string,
    command: string,
    options: {
      dir?: string;
      vars?: NodeJS.ProcessEnv;
      flags?: Array<string>;
    } = {},
  ): string =>
    runIn(agent, options.dir ?? home, home, options.vars ?? {}, [
      ...(options.flags ?? []),
      '--print',
      command,
    ]).out;

  let h = newHome();
  expect(
    'extensions.json: no files -> bundled defaults',
    print(h, '/hello config'),
    `  greeting: "${greeting}" (${greetingSource})`,
    '  showPaths: true (default)',
  );

  h = newHome();
  let user = join(h, configDir, 'extensions.json');
  mkdirSync(join(h, configDir), { recursive: true });
  writeFileSync(user, '{"hello-world": {"greeting": "FromUser"}}\n');
  expect(
    `extensions.json: user file ~/${configDir} overrides the bundled defaults`,
    print(h, '/hello'),
    `FromUser from ${name}`,
  );
  expect(
    '/hello config: source of each value',
    print(h, '/hello config'),
    '  greeting: "FromUser" (user)',
    '  showPaths: true (default)',
    `  user: ${user}`,
  );

  h = newHome();
  mkdirSync(join(h, 'xc', agent.xdgName), { recursive: true });
  mkdirSync(join(h, configDir), { recursive: true });
  writeFileSync(
    join(h, 'xc', agent.xdgName, 'extensions.json'),
    '{"hello-world": {"greeting": "FromXdg"}}\n',
  );
  writeFileSync(
    join(h, configDir, 'extensions.json'),
    '{"hello-world": {"greeting": "NotRead"}}\n',
  );
  expect(
    `extensions.json: user file at $XDG_CONFIG_HOME/${agent.xdgName}`,
    print(h, '/hello', { vars: { XDG_CONFIG_HOME: join(h, 'xc') } }),
    `FromXdg from ${name}`,
  );

  h = newHome();
  const project = join(h, 'proj');
  mkdirSync(join(h, configDir), { recursive: true });
  mkdirSync(join(project, configDir), { recursive: true });
  writeFileSync(
    join(h, configDir, 'extensions.json'),
    '{"hello-world": {"greeting": "FromUser"}}\n',
  );
  writeFileSync(
    join(project, configDir, 'extensions.json'),
    '{"hello-world": {"greeting": "FromProject"}}\n',
  );
  expect(
    'extensions.json: project file wins in a trusted project (--approve)',
    print(h, '/hello', { dir: project, flags: ['--approve'] }),
    `FromProject from ${name}`,
  );
  expect(
    '/hello config: project source',
    print(h, '/hello config', { dir: project, flags: ['--approve'] }),
    '  greeting: "FromProject" (project)',
  );
  expect(
    'extensions.json: project file ignored when untrusted (--no-approve)',
    print(h, '/hello', { dir: project, flags: ['--no-approve'] }),
    `FromUser from ${name}`,
  );
  expect(
    'extensions.json: project file ignored without a trust decision',
    print(h, '/hello', { dir: project }),
    `FromUser from ${name}`,
  );

  h = newHome();
  user = join(h, configDir, 'extensions.json');
  mkdirSync(join(h, configDir), { recursive: true });
  writeFileSync(user, '{"hello-world": {"greeting": 1}}\n');
  expect(
    'extensions.json: invalid value warns with file and path, keeps the valid value',
    print(h, '/hello'),
    `~${user}: hello-world.greeting: must be string`,
    `${greeting} from ${name}`,
  );

  writeFileSync(user, '{\n  "hello-world": {"greeting": "x",}\n}\n');
  expect(
    'extensions.json: invalid JSON warns with file and position, layer ignored',
    print(h, '/hello'),
    `~${user}: invalid JSON at line 2, column 35`,
    `${greeting} from ${name}`,
  );

  writeFileSync(user, '{"no-such-extension": {"a": 1}}\n');
  expect(
    'extensions.json: unknown key warns only',
    print(h, '/hello'),
    `~${user}: unknown key "no-such-extension"`,
    `${greeting} from ${name}`,
  );

  h = newHome();
  print(h, '/hello');
  const copied = join(h, configDir, 'extensions.schema.json');
  check(
    existsSync(copied) &&
      readFileSync(join(DIST, name, 'extensions.schema.json')).equals(
        readFileSync(copied),
      ),
    'extensions.schema.json copied into the config dir',
  );

  h = newHome();
  mkdirSync(join(h, configDir), { recursive: true });
  await checkLiveReload(agent, h);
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
  if (agent.hello) {
    const valid = schemaAccepts(schema, {
      $schema: './extensions.schema.json',
      'hello-world': { greeting: 'Ahoy' },
      other: {},
    });
    const invalid = schemaAccepts(schema, { 'hello-world': { greeting: 1 } });
    check(
      valid && !invalid,
      'extensions.schema.json accepts a valid file and rejects greeting: 1',
      `valid file accepted: ${valid}, greeting: 1 accepted: ${invalid}`,
    );
  }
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

// Print and RPC mode never load the theme or show startup messages: only the interactive UI does.
async function verifyInteractiveStartup(agent: Agent): Promise<void> {
  if (findTmux() === undefined) {
    skip('interactive startup needs tmux, which is not on PATH');
    return;
  }
  const h = newHome();
  mkdirSync(join(h, agent.configDir), { recursive: true });
  writeFileSync(
    join(h, agent.configDir, 'settings.json'),
    `${JSON.stringify(TUI_SETTINGS)}\n`,
  );
  // A directory of its own: the home holds the config dir, which would make it a project to trust first.
  const project = join(h, 'project');
  mkdirSync(project);
  const tui = startTui({
    bin: agent.bin,
    cwd: project,
    env: {
      HOME: h,
      PATH,
      TERM: 'xterm-256color',
      ANTHROPIC_API_KEY: 'dummy-not-a-credential',
      PI_OFFLINE: '1',
    },
  });
  try {
    // The footer's context usage (`0.0%/128k`) shows once the editor is up, past any dialog.
    const ready = await tui.waitFor((screen) => /\d%\/\d/.test(screen));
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
  const helloSettings = resolved.extensionSettings['hello-world'];
  const greeting = helloSettings?.greeting;
  return {
    ...resolved,
    bin: join(DIST, resolved.name, resolved.name),
    shipped: resolved.extensions
      .flatMap((extension) =>
        extension.configName === undefined ? [] : [extension.configName],
      )
      .toSorted()
      .join(' '),
    hello: resolved.extensions.some(
      (extension) => extension.configName === 'hello-world',
    ),
    resources: resolved.extensions.some(
      (extension) => extension.configName === 'resources',
    ),
    greeting: greeting === undefined ? '' : String(greeting),
    greetingSource:
      'greeting' in (resolved.extensionOverrides['hello-world'] ?? {})
        ? 'bundled'
        : 'default',
  };
}

function home(dir: string): Dirs {
  return { config: dir, data: dir, state: dir, cache: join(dir, 'cache') };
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
  const { name, configDir, xdgName, bin } = agent;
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
  verifyToolSearchEnabled(agent);
  verifySchema(agent);
  await verifyBundledResources(agent);

  if (!agent.hello) {
    skip(
      `XDG matrix, /hello, permissions, extensions.json and live reload need hello-world, which ${name} does not ship`,
    );
    return;
  }

  let h = newHome();
  checkCase(agent, 'no XDG', home(join(h, configDir)), h);
  check(
    mode(join(h, configDir)) === '700',
    'config dir mode 0700',
    mode(join(h, configDir)),
  );
  const auth = join(h, configDir, 'auth.json');
  check(
    existsSync(auth) && mode(auth) === '600',
    'auth.json mode 0600',
    existsSync(auth) ? mode(auth) : `${auth}: no such file`,
  );

  h = newHome();
  checkCase(
    agent,
    'all XDG set',
    {
      config: join(h, 'xc', xdgName),
      data: join(h, 'xd', xdgName),
      state: join(h, 'xs', xdgName),
      cache: join(h, 'xk', xdgName),
    },
    h,
    {
      XDG_CONFIG_HOME: join(h, 'xc'),
      XDG_DATA_HOME: join(h, 'xd'),
      XDG_STATE_HOME: join(h, 'xs'),
      XDG_CACHE_HOME: join(h, 'xk'),
    },
  );
  check(
    !existsSync(join(h, configDir)),
    `all XDG set: nothing in ~/${configDir}`,
    existsSync(join(h, configDir)) ? files(join(h, configDir)).join('\n') : '',
  );

  h = newHome();
  checkCase(
    agent,
    'only XDG_CONFIG_HOME',
    { ...home(join(h, configDir)), config: join(h, 'xc', xdgName) },
    h,
    { XDG_CONFIG_HOME: join(h, 'xc') },
  );

  h = newHome();
  checkCase(
    agent,
    'relative XDG_CONFIG_HOME ignored',
    home(join(h, configDir)),
    h,
    { XDG_CONFIG_HOME: 'foo' },
  );

  h = newHome();
  checkCase(
    agent,
    `${agent.envAgentDir} overrides XDG`,
    home(join(h, 'custom')),
    h,
    {
      [agent.envAgentDir]: join(h, 'custom'),
      XDG_CONFIG_HOME: join(h, 'xc'),
      XDG_DATA_HOME: join(h, 'xd'),
      XDG_STATE_HOME: join(h, 'xs'),
      XDG_CACHE_HOME: join(h, 'xk'),
    },
  );

  h = newHome();
  const reply = runIn(agent, h, h, {}, ['--print', '/hello']).out;
  check(
    reply.split('\n').includes(`${agent.greeting} from ${name}`),
    `/hello replies "${agent.greeting} from ${name}"`,
    reply,
  );

  await verifyExtensionsJson(agent);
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
