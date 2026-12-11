import {
  constants,
  cpSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { isJsonObject, parseJsonLines, resolveAgent } from '@devastion/harness';
import type { AgentInfo, JsonObject } from '@devastion/harness';
import { skillRead } from './checks.ts';
import type { Check, CheckResult } from './checks.ts';
import { gradeAssertions } from './grade.ts';
import type { AssertionResult } from './grade.ts';
import { exec, quote } from './proc.ts';
import type { Proc } from './proc.ts';
import { settings } from './settings.ts';
import { readTranscript } from './transcript.ts';
import type { Transcript } from './transcript.ts';

export type Variant = 'with_skill' | 'without_skill';

interface TriggerOutcome {
  shouldTrigger: boolean;
  split: 'train' | 'validation';
  triggered: boolean;
}

export interface EvalCase {
  name: string;
  fixture?: string;
  fixtureDir?: string;
  files?: ReadonlyArray<{ from: string; to: string }>;
  variant?: Variant;
  skill?: string;
  skillHash?: string;
  evalsHash?: string;
  assertions?: ReadonlyArray<string>;
  trigger?: Omit<TriggerOutcome, 'triggered'>;
  prompt: string;
  setup?: ReadonlyArray<string>;
  extensions?: JsonObject;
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
  variant?: Variant;
  skill?: string;
  skillHash?: string;
  evalsHash?: string;
  trigger?: TriggerOutcome;
  pass: boolean;
  errored: boolean;
  durationMs: number;
  exitCode: number | null;
  checks: Array<CheckResult>;
  guard?: CheckResult;
  assertions: Array<AssertionResult>;
  judgeUsage: Transcript['usage'];
  toolCalls: Array<{ name: string; isError: boolean }>;
  usage: Transcript['usage'];
  finalText: string;
  stderr: string;
  setupLog?: string;
}

const EVALS_DIR = join(import.meta.dirname, '..');
function sawSkillRead(stdout: string, skill: string): boolean {
  const lines = stdout.split('\n').slice(0, -1);
  return lines.some((line) => {
    if (!line.startsWith('{')) {
      return false;
    }
    try {
      const event: unknown = JSON.parse(line);
      return (
        isJsonObject(event) &&
        event.type === 'tool_execution_start' &&
        event.toolName === 'read' &&
        isJsonObject(event.args) &&
        String(event.args.path).endsWith(`skills/${skill}/SKILL.md`)
      );
    } catch {
      return false;
    }
  });
}

const baselines = new Map<string, string>();

function withoutSkill(agent: AgentInfo, evalCase: EvalCase): AgentInfo {
  if (evalCase.variant !== 'without_skill' || !evalCase.skill) {
    return agent;
  }
  const skill = evalCase.skill;
  const key = `${agent.bin}\0${skill}`;
  let bin = baselines.get(key);
  if (bin === undefined) {
    const dist = dirname(agent.bin);
    const copy = join(
      mkdtempSync(join(tmpdir(), 'eval-baseline-')),
      agent.name,
    );
    const skillDir = join(dist, 'skills', skill);
    cpSync(dist, dirname(copy), {
      recursive: true,
      mode: constants.COPYFILE_FICLONE,
      filter: (source) =>
        source !== skillDir && !source.startsWith(skillDir + sep),
    });
    bin = join(dirname(copy), agent.name);
    baselines.set(key, bin);
  }
  return { ...agent, bin };
}

process.on('exit', () => {
  for (const bin of baselines.values()) {
    rmSync(dirname(bin), { recursive: true, force: true });
  }
});

const SETUP_LOG = '.eval-setup.log';
const TAIL = 4000;
const RUN_ID =
  process.env.EVAL_RUN_ID ?? new Date().toISOString().replaceAll(/[:.]/g, '-');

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

export async function runEval(
  evalCase: EvalCase,
  run: number,
): Promise<EvalResult> {
  const s = settings();
  const agent = withoutSkill(resolveAgent(s.agent), evalCase);
  const fixture =
    evalCase.fixtureDir ??
    (evalCase.skill && !evalCase.fixture
      ? undefined
      : join(EVALS_DIR, 'fixtures', evalCase.fixture ?? evalCase.name));
  if (fixture !== undefined && !existsSync(fixture)) {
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
    await mkdir(workspace);
    if (fixture !== undefined) {
      cpSync(fixture, workspace, { recursive: true });
    }
    for (const file of evalCase.files ?? []) {
      cpSync(file.from, join(workspace, file.to), { recursive: true });
    }
    await mkdir(join(home, agent.configDir), { recursive: true, mode: 0o700 });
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

    const inEnv = (
      script: string,
      stopWhen?: (stdout: string) => boolean,
    ): Promise<Proc> => {
      if (s.isolation === 'local') {
        return exec('sh', ['-c', script], {
          cwd: workspace,
          ...(stopWhen && { stopWhen }),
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
          ...(stopWhen && { stopWhen }),
          env: { ...baseEnv, PATH: process.env.PATH ?? '/usr/bin:/bin' },
        },
      );
    };
    const bin = s.isolation === 'local' ? agent.bin : `/agent/${agent.name}`;
    const setupPrefix = setup ? `{ ${setup}; } > ${SETUP_LOG} 2>&1 && ` : '';

    const started = performance.now();
    const proc = await inEnv(
      `${setupPrefix}exec ${quote(bin)} ${agentArgs.map(quote).join(' ')} "$EVAL_PROMPT"`,
      evalCase.trigger && evalCase.skill
        ? (stdout) => sawSkillRead(stdout, evalCase.skill ?? '')
        : undefined,
    );
    const durationMs = Math.round(performance.now() - started);
    const transcript = readTranscript(parseJsonLines(proc.stdout));

    const runCheck = async (check: Check): Promise<CheckResult> => {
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
      return { name: check.name, ...outcome };
    };
    const checks: Array<CheckResult> = [];
    for (const check of evalCase.checks) {
      checks.push(await runCheck(check));
    }
    const stoppedOnSkillRead =
      evalCase.trigger !== undefined &&
      evalCase.skill !== undefined &&
      sawSkillRead(proc.stdout, evalCase.skill);
    const noOutput =
      transcript.usage.totalTokens === 0 ||
      (proc.code !== 0 && !stoppedOnSkillRead);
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
    const guard =
      evalCase.variant === 'without_skill' && evalCase.skill
        ? await runCheck(skillRead(evalCase.skill, false))
        : undefined;
    const diff = await inEnv(
      '{ echo "## recent commits"; git log -10 --format="%h %s" 2>/dev/null; echo "## last commit"; git show --format= HEAD 2>/dev/null; echo "## uncommitted changes"; git diff HEAD 2>/dev/null; git status --short 2>/dev/null; }',
    );
    const graded = await gradeAssertions(evalCase.assertions ?? [], {
      finalText: transcript.finalText,
      diff: `${diff.stdout}`,
      toolCalls: transcript.toolCalls.map((c) => ({
        name: c.name,
        isError: c.isError,
      })),
    });
    const result: EvalResult = {
      case: evalCase.name,
      run,
      agent: agent.name,
      provider: s.provider,
      model: s.model,
      isolation: s.isolation,
      ...(evalCase.variant && { variant: evalCase.variant }),
      ...(evalCase.skill && { skill: evalCase.skill }),
      ...(evalCase.skillHash && { skillHash: evalCase.skillHash }),
      ...(evalCase.evalsHash && { evalsHash: evalCase.evalsHash }),
      ...(evalCase.trigger && {
        trigger: {
          ...evalCase.trigger,
          triggered: checks[0]?.pass === true,
        },
      }),
      pass:
        proc.code === 0 &&
        transcript.usage.totalTokens > 0 &&
        checks.every((c) => c.pass) &&
        graded.results.every((a) => a.passed),
      errored: transcript.providerError !== undefined || noOutput,
      durationMs,
      exitCode: proc.code,
      checks,
      ...(guard && { guard }),
      assertions: graded.results,
      judgeUsage: graded.usage,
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
    const fileName = evalCase.variant
      ? `${evalCase.name}.${evalCase.variant}.${run}.json`
      : `${evalCase.name}.${run}.json`;
    await writeFile(
      join(out, fileName),
      `${JSON.stringify(result, null, 2)}\n`,
    );
    return result;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export function runNumbers(): Array<number> {
  const runs = Math.max(1, Number(process.env.EVAL_RUNS ?? '1') || 1);
  return Array.from({ length: runs }, (_, i) => i + 1);
}
