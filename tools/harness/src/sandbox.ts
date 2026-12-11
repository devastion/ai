import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { arr, isJsonObject, parseJsonLines, parseObject, str } from './json.ts';
import type { JsonObject } from './json.ts';
import type { MockModel } from './mock-model.ts';
import { startTui } from './tui.ts';
import type { Tui } from './tui.ts';

/**
 * The user settings every sandbox starts with. A fresh config plays Pi's Radius intro and offers a sign-in dialog
 * in the interactive UI, which swallow the first keys a test sends.
 */
export const TUI_SETTINGS = { radiusIntroShown: true };

export const ROOT = resolve(import.meta.dirname, '../../..');

export interface AgentInfo {
  name: string;
  configDir: string;
  bin: string;
}

export function resolveAgent(name?: string): AgentInfo {
  const args = [
    join(ROOT, 'apps/agents/scripts/resolve-config.ts'),
    ...(name ? ['--agent', name] : []),
  ];
  const resolved = parseObject(
    execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' }),
  );
  const first = arr(resolved.agents).find(isJsonObject);
  const agent = first && {
    name: str(first.name) ?? '',
    configDir: str(first.configDir) ?? '',
  };
  if (!agent?.name || !agent.configDir) {
    throw new Error('apps/agents/agent.config.ts defines no agents');
  }
  const bin = join(ROOT, 'apps/agents/dist', agent.name, agent.name);
  if (!existsSync(bin)) {
    throw new Error(
      `${bin} is missing: run \`vp run build -- --agent ${agent.name}\` first`,
    );
  }
  return { name: agent.name, configDir: agent.configDir, bin };
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface Sandbox {
  agent: AgentInfo;
  home: string;
  project: string;
  configDir: string;
  /** The clean environment every run starts from. */
  env: Record<string, string>;
  /** The arguments that select the mock model, when there is one. */
  modelArgs: ReadonlyArray<string>;
  run(args: ReadonlyArray<string>, options?: RunOptions): Promise<RunResult>;
  print(
    prompt: string,
    options?: RunOptions & { args?: ReadonlyArray<string> },
  ): Promise<RunResult>;
  json(
    prompt: string,
    options?: RunOptions & { args?: ReadonlyArray<string> },
  ): Promise<RunResult & { events: Array<JsonObject> }>;
  write(path: string, content: string): Promise<string>;
  read(path: string): Promise<string>;
  extensionsJson(value: JsonObject, layer?: 'user' | 'project'): Promise<void>;
  /** Starts the interactive UI in a private tmux server, in the project, with the mock model. Close it yourself. */
  tui(args?: ReadonlyArray<string>): Tui;
  cleanup(): Promise<void>;
}

export interface SandboxOptions {
  agent?: string;
  model?: MockModel;
}

export async function createSandbox(
  options: SandboxOptions = {},
): Promise<Sandbox> {
  const agent = resolveAgent(options.agent);
  const home = await realpath(await mkdtemp(join(tmpdir(), 'harness-')));
  const project = join(home, 'project');
  const configDir = join(home, agent.configDir);
  await mkdir(project, { recursive: true });
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  await writeFile(
    join(configDir, 'settings.json'),
    `${JSON.stringify(TUI_SETTINGS, null, 2)}\n`,
  );
  if (options.model) {
    const models = {
      providers: {
        [options.model.provider]: {
          baseUrl: options.model.baseUrl,
          api: 'openai-completions',
          apiKey: 'mock-not-a-credential',
          models: [{ id: options.model.model }],
        },
      },
    };
    await writeFile(
      join(configDir, 'models.json'),
      `${JSON.stringify(models, null, 2)}\n`,
    );
  }
  const modelArgs = options.model
    ? ['--provider', options.model.provider, '--model', options.model.model]
    : [];

  const env = {
    HOME: home,
    PATH: '/usr/bin:/bin',
    TERM: 'dumb',
    PI_OFFLINE: '1',
  };
  const run = (
    args: ReadonlyArray<string>,
    runOptions: RunOptions = {},
  ): Promise<RunResult> =>
    new Promise((resolveRun, reject) => {
      const child = spawn(agent.bin, [...args], {
        cwd: runOptions.cwd ?? project,
        env: { ...env, ...runOptions.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', (d: string) => {
        stdout += d;
      });
      child.stderr.setEncoding('utf8').on('data', (d: string) => {
        stderr += d;
      });
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
      }, runOptions.timeoutMs ?? 60_000);
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        resolveRun({ code, stdout, stderr });
      });
    });

  const abs = (path: string): string => resolve(project, path);
  return {
    agent,
    home,
    project,
    configDir,
    env,
    modelArgs,
    run,
    print: (prompt, o = {}) =>
      run([...modelArgs, ...(o.args ?? []), '--print', prompt], o),
    async json(prompt, o = {}) {
      const result = await run(
        [...modelArgs, ...(o.args ?? []), '--mode', 'json', prompt],
        o,
      );
      return { ...result, events: parseJsonLines(result.stdout) };
    },
    async write(path, content) {
      const target = abs(path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
      return target;
    },
    read: (path) => readFile(abs(path), 'utf8'),
    async extensionsJson(value, layer = 'user') {
      const dir = layer === 'user' ? configDir : join(project, agent.configDir);
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, 'extensions.json'),
        `${JSON.stringify(value, null, 2)}\n`,
      );
    },
    tui: (args = []) =>
      startTui({
        bin: agent.bin,
        args: [...modelArgs, ...args],
        cwd: project,
        env: { ...env, TERM: 'xterm-256color' },
      }),
    cleanup: () => rm(home, { recursive: true, force: true }),
  };
}
