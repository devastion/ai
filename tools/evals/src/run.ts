// Runs one eval case: copies its fixture into a fresh workspace, runs the built agent once in JSON mode against a real
// model, runs the case's checks, and writes the result to tools/evals/.eval/<run id>/<case>.<n>.json.
//
// Isolation (EVAL_ISOLATION): `docker` (default) runs setup, agent and checks in a fresh container with only the
// workspace, a temporary HOME and the agent's dist directory (read-only) mounted; it needs a Linux build of the agent.
// `local` runs them on this machine with a temporary HOME and an explicit environment: the agent's bash tool then runs
// on the host, behind the safety gate only. Use it knowingly.
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
} from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseJsonLines, resolveAgent } from '@devastion/harness';
import type { JsonObject } from '@devastion/harness';
import type { Check, CheckResult } from './checks.ts';
import { readTranscript } from './transcript.ts';
import type { Transcript } from './transcript.ts';

export interface EvalCase {
  /** Kebab-case id: the fixture directory under tools/evals/fixtures/ and the result file name. */
  name: string;
  prompt: string;
  /** Shell commands run in the workspace before the agent, e.g. `npm ci`. Install into the workspace: checks run in a
   * fresh container that sees only the workspace. */
  setup?: ReadonlyArray<string>;
  /** The user `extensions.json` for the run. */
  extensions?: JsonObject;
  /** The `mcpServers` of the user `mcp.json` for the run. */
  mcpServers?: JsonObject;
  checks: ReadonlyArray<Check>;
}

export interface EvalResult {
  case: string;
  run: number;
  agent: string;
  provider: string;
  model: string;
  isolation: 'docker' | 'local';
  pass: boolean;
  durationMs: number;
  exitCode: number | null;
  checks: Array<CheckResult>;
  toolCalls: Array<{ name: string; isError: boolean }>;
  usage: Transcript['usage'];
  finalText: string;
  stderr: string;
  /** The end of the setup commands' output, when the case has setup. */
  setupLog?: string;
}

const EVALS_DIR = join(import.meta.dirname, '..');
const SETUP_LOG = '.eval-setup.log';
/** The most characters of model or process output kept in a result. */
const TAIL = 4000;
const RUN_ID =
  process.env.EVAL_RUN_ID ?? new Date().toISOString().replaceAll(/[:.]/g, '-');

interface Settings {
  provider: string;
  model: string;
  keyVar: string;
  isolation: 'docker' | 'local';
  image: string;
  runs: number;
  agent?: string;
}

/** The run's settings from EVAL_* variables; throws with what to set when one is missing. */
export function settings(): Settings {
  const provider = process.env.EVAL_PROVIDER?.trim();
  const model = process.env.EVAL_MODEL?.trim();
  if (!provider || !model) {
    throw new Error(
      'Set EVAL_PROVIDER and EVAL_MODEL (for example anthropic and claude-opus-5-5).',
    );
  }
  const keyVar =
    process.env.EVAL_API_KEY_VAR ??
    `${provider.toUpperCase().replaceAll(/[^A-Z0-9]/g, '_')}_API_KEY`;
  if (!process.env[keyVar]) {
    throw new Error(
      `Set ${keyVar} (or name another variable in EVAL_API_KEY_VAR): it is the only credential the run gets.`,
    );
  }
  const isolation = process.env.EVAL_ISOLATION === 'local' ? 'local' : 'docker';
  const agent = process.env.EVAL_AGENT;
  return {
    provider,
    model,
    keyVar,
    isolation,
    image: process.env.EVAL_IMAGE ?? 'node:22-bookworm',
    runs: Math.max(1, Number(process.env.EVAL_RUNS ?? '1') || 1),
    ...(agent && { agent }),
  };
}

/** The end of a file (TAIL characters); empty when it does not exist. */
function readTail(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8').slice(-TAIL) : '';
}

function isElf(file: string): boolean {
  const fd = openSync(file, 'r');
  try {
    const magic = Buffer.alloc(4);
    readSync(fd, magic, 0, 4, 0);
    return magic.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
  } finally {
    closeSync(fd);
  }
}

interface Proc {
  code: number | null;
  stdout: string;
  stderr: string;
}

function exec(
  command: string,
  args: ReadonlyArray<string>,
  options: { cwd?: string; env: NodeJS.ProcessEnv },
): Promise<Proc> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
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
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

const quote = (value: string): string =>
  `'${value.replaceAll("'", String.raw`'\''`)}'`;

export async function runEval(
  evalCase: EvalCase,
  run: number,
): Promise<EvalResult> {
  const s = settings();
  const agent = resolveAgent(s.agent);
  const fixture = join(EVALS_DIR, 'fixtures', evalCase.name);
  if (!existsSync(fixture)) {
    throw new Error(`missing fixture ${fixture}`);
  }
  if (s.isolation === 'docker' && !isElf(agent.bin)) {
    throw new Error(
      `${agent.bin} is not a Linux binary, so it cannot run in a container. Build the agent on Linux, or set EVAL_ISOLATION=local to run on this machine (its bash tool then runs on the host, behind the safety gate only).`,
    );
  }
  const root = await realpath(
    await mkdtemp(join(tmpdir(), `eval-${evalCase.name}-`)),
  );
  try {
    const workspace = join(root, 'work');
    const home = join(root, 'home');
    cpSync(fixture, workspace, { recursive: true });
    await mkdir(join(home, agent.configDir), { recursive: true, mode: 0o700 });
    // A custom provider (a local or proxy endpoint) is defined in models.json, as for any agent.
    if (process.env.EVAL_MODELS_JSON) {
      cpSync(
        process.env.EVAL_MODELS_JSON,
        join(home, agent.configDir, 'models.json'),
      );
    }
    if (evalCase.extensions) {
      await writeFile(
        join(home, agent.configDir, 'extensions.json'),
        `${JSON.stringify(evalCase.extensions, null, 2)}\n`,
      );
    }
    if (evalCase.mcpServers) {
      await writeFile(
        join(home, agent.configDir, 'mcp.json'),
        `${JSON.stringify({ mcpServers: evalCase.mcpServers }, null, 2)}\n`,
      );
    }
    const setup = (evalCase.setup ?? []).join(' && ');
    const agentArgs = [
      '--provider',
      s.provider,
      '--model',
      s.model,
      '--mode',
      'json',
    ];
    const baseEnv = {
      TERM: 'dumb',
      [s.keyVar]: process.env[s.keyVar] ?? '',
      EVAL_PROMPT: evalCase.prompt,
    };

    // One command in the run's environment: `sh -c script` in the container, or on the host in the workspace.
    const inEnv = (script: string): Promise<Proc> => {
      if (s.isolation === 'local') {
        return exec('sh', ['-c', script], {
          cwd: workspace,
          env: {
            ...baseEnv,
            HOME: home,
            PATH: process.env.PATH ?? '/usr/bin:/bin',
          },
        });
      }
      const user =
        process.getuid && process.getgid
          ? ['--user', `${process.getuid()}:${process.getgid()}`]
          : [];
      return exec(
        'docker',
        [
          'run',
          '--rm',
          ...user,
          '-v',
          `${workspace}:/work`,
          '-v',
          `${home}:/home/eval`,
          '-v',
          `${dirname(agent.bin)}:/agent:ro`,
          '-w',
          '/work',
          '-e',
          'HOME=/home/eval',
          '-e',
          'TERM',
          '-e',
          s.keyVar,
          '-e',
          'EVAL_PROMPT',
          s.image,
          'sh',
          '-c',
          script,
        ],
        { env: { ...baseEnv, PATH: process.env.PATH ?? '/usr/bin:/bin' } },
      );
    };
    const bin = s.isolation === 'local' ? agent.bin : `/agent/${agent.name}`;
    const setupPrefix = setup ? `{ ${setup}; } > ${SETUP_LOG} 2>&1 && ` : '';

    const started = performance.now();
    const proc = await inEnv(
      `${setupPrefix}exec ${quote(bin)} ${agentArgs.map(quote).join(' ')} "$EVAL_PROMPT"`,
    );
    const durationMs = Math.round(performance.now() - started);
    const transcript = readTranscript(parseJsonLines(proc.stdout));

    const checks: Array<CheckResult> = [];
    for (const check of evalCase.checks) {
      const outcome = await check.run({
        workspace,
        transcript,
        async exec(argv) {
          const result = await inEnv(argv.map(quote).join(' '));
          return {
            code: result.code,
            output: `${result.stdout}${result.stderr}`,
          };
        },
      });
      checks.push({ name: check.name, ...outcome });
    }
    const result: EvalResult = {
      case: evalCase.name,
      run,
      agent: agent.name,
      provider: s.provider,
      model: s.model,
      isolation: s.isolation,
      pass: proc.code === 0 && checks.every((c) => c.pass),
      durationMs,
      exitCode: proc.code,
      checks,
      toolCalls: transcript.toolCalls.map((c) => ({
        name: c.name,
        isError: c.isError,
      })),
      usage: transcript.usage,
      finalText: transcript.finalText.slice(0, TAIL),
      stderr: proc.stderr.slice(-TAIL),
      ...(setup && { setupLog: readTail(join(workspace, SETUP_LOG)) }),
    };
    const out = join(EVALS_DIR, '.eval', RUN_ID);
    await mkdir(out, { recursive: true });
    await writeFile(
      join(out, `${evalCase.name}.${run}.json`),
      `${JSON.stringify(result, null, 2)}\n`,
    );
    return result;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The run numbers for EVAL_RUNS (default 1), for `it.each`. */
export function runNumbers(): Array<number> {
  const runs = Math.max(1, Number(process.env.EVAL_RUNS ?? '1') || 1);
  return Array.from({ length: runs }, (_, i) => i + 1);
}
