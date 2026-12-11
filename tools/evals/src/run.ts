import {
  closeSync,
  cpSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
} from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { isJsonObject, parseJsonLines, resolveAgent } from '@devastion/harness';
import type { AgentInfo, JsonObject } from '@devastion/harness';
import type { Check, CheckResult } from './checks.ts';
import { gradeRun } from './grader.ts';
import type { Expectation } from './grader.ts';
import { exec, quote } from './proc.ts';
import type { Proc } from './proc.ts';
import { settings } from './settings.ts';
import { readTranscript } from './transcript.ts';
import type { Transcript } from './transcript.ts';
import { writeRunArtifacts } from './artifacts.ts';

export interface RunSpec {
  name: string;
  agent: AgentInfo;
  prompt: string;
  fixtureDir?: string;
  files?: ReadonlyArray<{ from: string; to: string }>;
  setup?: ReadonlyArray<string>;
  extensions?: JsonObject;
  mcpServers?: JsonObject;
  homeFiles?: Readonly<Record<string, string>>;
  skills?: ReadonlyArray<string>;
  checks?: ReadonlyArray<Check>;
  stopWhen?: (stdout: string) => boolean;
  timeoutMs?: number;
}

export interface RunOutcome {
  agent: AgentInfo;
  proc: Proc;
  transcript: Transcript;
  durationMs: number;
  startedAt: Date;
  endedAt: Date;
  checks: Array<CheckResult>;
  errored: boolean;
  setupLog?: string;
}

export interface EvalCase {
  name: string;
  fixture?: string;
  fixtureDir?: string;
  files?: ReadonlyArray<{ from: string; to: string }>;
  assertions?: ReadonlyArray<string>;
  prompt: string;
  setup?: ReadonlyArray<string>;
  extensions?: JsonObject;
  mcpServers?: JsonObject;
  checks: ReadonlyArray<Check>;
}

export interface EvalResult {
  case: string;
  run: number;
  runDir: string;
  agent: string;
  provider: string;
  model: string;
  isolation: 'docker' | 'local';
  pass: boolean;
  errored: boolean;
  durationMs: number;
  exitCode: number | null;
  checks: Array<CheckResult>;
  assertions: Array<Expectation>;
  judgeUsage: Transcript['usage'];
  toolCalls: Array<{ name: string; isError: boolean }>;
  usage: Transcript['usage'];
  finalText: string;
  stderr: string;
  setupLog?: string;
}

const EVALS_DIR = join(import.meta.dirname, '..');
export const EVAL_DIR = join(EVALS_DIR, '.eval');
const SETUP_LOG = '.eval-setup.log';
const SNAPSHOT_DIR = '.eval-snapshot';
const TAIL = 4000;
const RUN_ID =
  process.env.EVAL_RUN_ID ?? new Date().toISOString().replaceAll(/[:.]/g, '-');

const snapshotGit = `git --git-dir="$HOME/${SNAPSHOT_DIR}" --work-tree=. -c user.name=Eval -c user.email=eval@example.com`;
const SNAPSHOT_SCRIPT = [
  `${snapshotGit} init -q`,
  `mkdir -p "$HOME/${SNAPSHOT_DIR}/info"`,
  `echo ${SETUP_LOG} >> "$HOME/${SNAPSHOT_DIR}/info/exclude"`,
  `${snapshotGit} add -A`,
  `${snapshotGit} commit -q --allow-empty -m snapshot`,
].join(' && ');
const DIFF_SCRIPT = `{ ${[
  'echo "## recent commits"',
  'git log -10 --format="%h %s" 2>/dev/null',
  'echo',
  'echo "## changes since the run started"',
  `${snapshotGit} add -A >/dev/null 2>&1`,
  `${snapshotGit} diff --cached HEAD 2>/dev/null`,
  'echo',
  'echo "## git status"',
  'git status --short 2>/dev/null',
].join('; ')}; }`;
const CREATED_SCRIPT = `${snapshotGit} diff --cached --name-only --diff-filter=A HEAD 2>/dev/null`;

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

export async function executeRun(
  spec: RunSpec,
  runDir?: string,
): Promise<RunOutcome> {
  const s = settings();
  const { agent } = spec;
  if (spec.fixtureDir !== undefined && !existsSync(spec.fixtureDir)) {
    throw new Error(`missing fixture ${spec.fixtureDir}`);
  }
  if (s.isolation === 'docker' && !isElf(agent.bin)) {
    throw new Error(
      `${agent.bin} is not a Linux binary, so it cannot run in a container. Build the agent on Linux, or set EVAL_ISOLATION=local to run on this machine (its bash tool then runs on the host, behind the safety gate only).`,
    );
  }
  const root = await realpath(
    await mkdtemp(join(tmpdir(), `eval-${spec.name}-`)),
  );
  try {
    const workspace = join(root, 'work');
    const home = join(root, 'home');
    await mkdir(workspace);
    if (spec.fixtureDir !== undefined) {
      cpSync(spec.fixtureDir, workspace, { recursive: true });
    }
    for (const file of spec.files ?? []) {
      cpSync(file.from, join(workspace, file.to), { recursive: true });
    }
    await mkdir(join(home, agent.configDir), { recursive: true, mode: 0o700 });
    if (process.env.EVAL_MODELS_JSON) {
      cpSync(
        process.env.EVAL_MODELS_JSON,
        join(home, agent.configDir, 'models.json'),
      );
    }
    if (spec.extensions) {
      await writeFile(
        join(home, agent.configDir, 'extensions.json'),
        `${JSON.stringify(spec.extensions, null, 2)}\n`,
      );
    }
    if (spec.mcpServers) {
      await writeFile(
        join(home, agent.configDir, 'mcp.json'),
        `${JSON.stringify({ mcpServers: spec.mcpServers }, null, 2)}\n`,
      );
    }
    for (const [path, content] of Object.entries(spec.homeFiles ?? {})) {
      await mkdir(dirname(join(home, path)), { recursive: true });
      await writeFile(join(home, path), content);
    }
    const setup = (spec.setup ?? []).join(' && ');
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
      EVAL_PROMPT: spec.prompt,
    };

    const inEnv = (
      script: string,
      options: {
        stopWhen?: (stdout: string) => boolean;
        timeoutMs?: number;
      } = {},
    ): Promise<Proc> => {
      if (s.isolation === 'local') {
        return exec('sh', ['-c', script], {
          cwd: workspace,
          ...options,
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
        {
          ...options,
          env: { ...baseEnv, PATH: process.env.PATH ?? '/usr/bin:/bin' },
        },
      );
    };
    const bin = s.isolation === 'local' ? agent.bin : `/agent/${agent.name}`;
    const prefix = [
      ...(setup ? [`{ ${setup}; } > ${SETUP_LOG} 2>&1`] : []),
      ...(runDir === undefined ? [] : [`{ ${SNAPSHOT_SCRIPT}; } > /dev/null`]),
    ]
      .map((step) => `${step} && `)
      .join('');
    const skillArgs = (spec.skills ?? [])
      .map((path) => `--skill "$HOME"/${quote(path)} `)
      .join('');

    const startedAt = new Date();
    const started = performance.now();
    const proc = await inEnv(
      `${prefix}exec ${quote(bin)} ${agentArgs.map(quote).join(' ')} ${skillArgs}"$EVAL_PROMPT"`,
      {
        ...(spec.stopWhen && { stopWhen: spec.stopWhen }),
        ...(spec.timeoutMs !== undefined && { timeoutMs: spec.timeoutMs }),
      },
    );
    const durationMs = Math.round(performance.now() - started);
    const endedAt = new Date();
    const transcript = readTranscript(parseJsonLines(proc.stdout));

    const checks: Array<CheckResult> = [];
    for (const check of spec.checks ?? []) {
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
    const noOutput =
      transcript.usage.totalTokens === 0 || (proc.code !== 0 && !proc.stopped);
    if (transcript.providerError !== undefined) {
      checks.push({
        name: 'the provider answered',
        pass: false,
        detail: transcript.providerError,
      });
    } else if (noOutput) {
      checks.push({
        name: 'the model produced output',
        pass: false,
        detail: `exit code ${proc.code}, ${transcript.usage.totalTokens} tokens; stderr: ${proc.stderr.slice(-TAIL) || '(empty)'}`,
      });
    }
    const setupLog = setup ? readTail(join(workspace, SETUP_LOG)) : undefined;
    const outcome: RunOutcome = {
      agent,
      proc,
      transcript,
      durationMs,
      startedAt,
      endedAt,
      checks,
      errored: transcript.providerError !== undefined || noOutput,
      ...(setupLog !== undefined && { setupLog }),
    };
    if (runDir !== undefined) {
      const diff = await inEnv(DIFF_SCRIPT);
      const created = await inEnv(CREATED_SCRIPT);
      await writeRunArtifacts({
        runDir,
        workspace,
        prompt: spec.prompt,
        outcome,
        diff: diff.stdout,
        filesCreated: created.stdout.split('\n').filter(Boolean),
        ignore: [SETUP_LOG],
      });
    }
    return outcome;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function runEval(
  evalCase: EvalCase,
  run: number,
): Promise<EvalResult> {
  const s = settings();
  const agent = resolveAgent(s.agent);
  const runDir = join(EVAL_DIR, RUN_ID, `${evalCase.name}.${run}`);
  const outcome = await executeRun(
    {
      name: evalCase.name,
      agent,
      prompt: evalCase.prompt,
      fixtureDir:
        evalCase.fixtureDir ??
        join(EVALS_DIR, 'fixtures', evalCase.fixture ?? evalCase.name),
      ...(evalCase.files && { files: evalCase.files }),
      ...(evalCase.setup && { setup: evalCase.setup }),
      ...(evalCase.extensions && { extensions: evalCase.extensions }),
      ...(evalCase.mcpServers && { mcpServers: evalCase.mcpServers }),
      checks: evalCase.checks,
    },
    runDir,
  );
  const graded = await gradeRun({
    runDir,
    expectations: evalCase.assertions ?? [],
    checks: outcome.checks,
  });
  const { proc, transcript } = outcome;
  const result: EvalResult = {
    case: evalCase.name,
    run,
    runDir: relative(EVALS_DIR, runDir),
    agent: agent.name,
    provider: s.provider,
    model: s.model,
    isolation: s.isolation,
    pass:
      proc.code === 0 &&
      transcript.usage.totalTokens > 0 &&
      outcome.checks.every((c) => c.pass) &&
      graded.assertions.every((a) => a.passed),
    errored: outcome.errored,
    durationMs: outcome.durationMs,
    exitCode: proc.code,
    checks: outcome.checks,
    assertions: graded.assertions,
    judgeUsage: graded.usage,
    toolCalls: transcript.toolCalls.map((c) => ({
      name: c.name,
      isError: c.isError,
    })),
    usage: transcript.usage,
    finalText: transcript.finalText.slice(0, TAIL),
    stderr: proc.stderr.slice(-TAIL),
    ...(outcome.setupLog !== undefined && { setupLog: outcome.setupLog }),
  };
  await writeFile(
    join(EVAL_DIR, RUN_ID, `${basename(runDir)}.json`),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  return result;
}

function isEvalResult(value: unknown): value is EvalResult {
  return (
    isJsonObject(value) &&
    typeof value.case === 'string' &&
    typeof value.run === 'number' &&
    Array.isArray(value.checks) &&
    Array.isArray(value.assertions)
  );
}

export function isErrored(result: EvalResult): boolean {
  return result.errored === true || result.usage.totalTokens === 0;
}

export function readResults(dir: string): Array<EvalResult> {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      const value: unknown = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      return isEvalResult(value) ? [value] : [];
    });
}

export function runNumbers(): Array<number> {
  const runs = Math.max(1, Number(process.env.EVAL_RUNS ?? '1') || 1);
  return Array.from({ length: runs }, (_, i) => i + 1);
}
