#!/usr/bin/env node
/* oxlint-disable max-statements, complexity, max-lines-per-function -- main() is one linear CLI pipeline; the manifest read happens once at startup */
// Runs agent-skills-eval suites against the real pi agent. See README.md.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import { consoleReporter, evaluateSkills, OpenAICompatibleProvider } from 'agent-skills-eval';
import type { Provider, SkillsEvent } from 'agent-skills-eval';

import type { ExtensionsOption } from './src/argv.ts';
import { PiJudgeProvider } from './src/pi-judge.ts';
import { PiProvider } from './src/pi-provider.ts';
import { aggregate, casePassed, formatRates } from './src/runs.ts';
import type { CaseOutcome } from './src/runs.ts';

const USAGE_EXIT_CODE = 2;
const MS_PER_SECOND = 1000;
const ERROR_PREFIX_CHARS = 7;
const ERROR_PREVIEW_END = 300;

// oxlint-disable-next-line strict-void-return -- promisify's overloads are typed with void-returning callbacks
const execFileAsync = promisify(execFile);

const USAGE = `Usage: node run-evals.ts --root <skills dir> [options]

  --root <dir>             Skills root (required); every skill with evals/evals.json runs
  --workspace <dir>        Artifact and report directory (default .skill-evals)
  --model <m>              Target model for pi --model (default sonnet:high)
  --judge pi|openai        Judge backend (default pi)
  --judge-model <m>        Judge model (default: same as --model, with a warning)
  --base-url <url>         openai judge: endpoint (default $OPENAI_BASE_URL)
  --api-key-env <name>     openai judge: env var holding the key (default OPENAI_API_KEY)
  --concurrency <n>        Eval cases in parallel (default 2)
  --include <glob>         Skill path filter; repeatable
  --exclude <glob>         Skill path filter; repeatable
  --extensions <v>         none | default | comma-separated paths (default none)
  --agent-dir <dir>        PI_CODING_AGENT_DIR for every pi run (default: inherit)
  --runs <n>               Repeat the whole suite n times (own iteration each) and print a pass rate per case (default 1)
  --timeout <s>            Per pi run (default 600)
  --force-skill            Prefix the with_skill prompt with /skill:<name>
  --no-diff                Judge sees only the final text, not the workspace diff
  --keep-workspaces        Keep temp workspaces for debugging
  --pi-bin <path>          pi executable (default pi)
  -h, --help
`;

class UsageError extends Error {
  public override name = 'UsageError';
}

function positiveInt(value: string, flag: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new UsageError(`${flag} must be a positive integer`);
  }
  return n;
}

function parseExtensions(value: string): ExtensionsOption {
  if (value === 'none' || value === 'default') {
    return value;
  }
  const paths = value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (paths.length === 0) {
    throw new UsageError('--extensions must be none, default or a list of paths');
  }
  return paths;
}

async function getPiVersion(piBin: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(piBin, ['--version'], { timeout: 30_000 });
    return stdout.trim();
  } catch (error) {
    throw new Error(
      `cannot run "${piBin} --version": ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function getAgentSkillsEvalVersion(): string {
  const entry = fileURLToPath(import.meta.resolve('agent-skills-eval'));
  const manifest = path.join(path.dirname(entry), '..', 'package.json');
  const pkg: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
  if (
    typeof pkg === 'object' &&
    pkg !== null &&
    'version' in pkg &&
    typeof pkg.version === 'string'
  ) {
    return pkg.version;
  }
  return 'unknown';
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      workspace: { type: 'string', default: '.skill-evals' },
      model: { type: 'string', default: 'sonnet:high' },
      judge: { type: 'string', default: 'pi' },
      'judge-model': { type: 'string' },
      'base-url': { type: 'string' },
      'api-key-env': { type: 'string', default: 'OPENAI_API_KEY' },
      concurrency: { type: 'string', default: '2' },
      include: { type: 'string', multiple: true },
      exclude: { type: 'string', multiple: true },
      extensions: { type: 'string', default: 'none' },
      'agent-dir': { type: 'string' },
      runs: { type: 'string', default: '1' },
      timeout: { type: 'string', default: '600' },
      'force-skill': { type: 'boolean', default: false },
      'no-diff': { type: 'boolean', default: false },
      'keep-workspaces': { type: 'boolean', default: false },
      'pi-bin': { type: 'string', default: 'pi' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (values.root === undefined || values.root === '') {
    throw new UsageError('--root is required');
  }

  const concurrency = positiveInt(values.concurrency, '--concurrency');
  const runs = positiveInt(values.runs, '--runs');
  const timeoutMs = positiveInt(values.timeout, '--timeout') * MS_PER_SECOND;
  const extensions = parseExtensions(values.extensions);
  const judgeModel = values['judge-model'] ?? values.model;
  const piBin = values['pi-bin'];
  const agentDir = values['agent-dir'];

  const piVersion = await getPiVersion(piBin);
  const evalVersion = getAgentSkillsEvalVersion();
  process.stderr.write(`skill-evals: pi ${piVersion}, agent-skills-eval ${evalVersion}\n`);

  if (judgeModel === values.model) {
    process.stderr.write(
      `skill-evals: warning: judge and target both use ${judgeModel}; pass --judge-model to grade with a different model\n`,
    );
  }

  const target = new PiProvider({
    skillsRoot: values.root,
    model: values.model,
    piBin,
    ...(values.include === undefined ? {} : { include: values.include }),
    ...(values.exclude === undefined ? {} : { exclude: values.exclude }),
    extensions,
    ...(agentDir === undefined ? {} : { agentDir }),
    skillInvocation: values['force-skill'] ? 'force' : 'discover',
    output: values['no-diff'] ? 'text' : 'text+diff',
    timeoutMs,
    keepWorkspaces: values['keep-workspaces'],
  });

  let judge: Provider;
  if (values.judge === 'pi') {
    judge = new PiJudgeProvider({
      model: judgeModel,
      piBin,
      ...(agentDir === undefined ? {} : { agentDir }),
    });
  } else if (values.judge === 'openai') {
    const baseUrl = values['base-url'] ?? process.env['OPENAI_BASE_URL'];
    const apiKey = process.env[values['api-key-env']];
    if (baseUrl === undefined || baseUrl === '') {
      throw new UsageError('--judge openai needs --base-url or OPENAI_BASE_URL');
    }
    if (apiKey === undefined || apiKey === '') {
      throw new UsageError(
        `--judge openai: environment variable ${values['api-key-env']} is not set`,
      );
    }
    judge = new OpenAICompatibleProvider({
      providerName: 'openai-compatible',
      baseUrl,
      apiKey,
      model: judgeModel,
    });
  } else {
    throw new UsageError('--judge must be "pi" or "openai"');
  }

  // An eval case "errored" when the target run failed (output "ERROR: …"),
  // as opposed to running and failing its assertions.
  const reporter = consoleReporter();
  const errored: string[] = [];
  const outcomes: CaseOutcome[] = [];
  function onEvent(event: SkillsEvent): void {
    if (event.type === 'eval-end') {
      outcomes.push({
        skill: event.skill,
        evalSlug: event.evalSlug,
        mode: event.mode,
        passed: casePassed(event.grading.summary),
      });
    }
    if (event.type === 'eval-end' && event.output.startsWith('ERROR:')) {
      errored.push(
        `${event.skill}/${event.evalSlug}/${event.mode}: ${event.output.slice(ERROR_PREFIX_CHARS, ERROR_PREVIEW_END)}`,
      );
    }
    reporter(event);
  }

  const extensionsLabel = typeof extensions === 'string' ? extensions : extensions.join(',');
  let passed = 0;
  let failed = 0;
  let reportPath: string | undefined;
  // Sequential on purpose: each run gets its own iteration-N and report, and concurrency
  // inside a run is already bounded by --concurrency.
  for (let run = 1; run <= runs; run += 1) {
    if (runs > 1) {
      process.stderr.write(`\nskill-evals: run ${run}/${runs}\n`);
    }
    // oxlint-disable-next-line no-await-in-loop -- runs are sequential by design (own iteration-N each)
    const result = await evaluateSkills({
      root: values.root,
      workspace: values.workspace,
      baseline: true,
      target: { model: values.model, provider: target },
      judge: { model: judgeModel, provider: judge },
      ...(values.include === undefined ? {} : { include: values.include }),
      ...(values.exclude === undefined ? {} : { exclude: values.exclude }),
      concurrency,
      strict: true,
      workspaceLayout: 'iteration',
      report: true,
      // Records which context the agent ran with (spec §10 Q1).
      reportTitle: `pi ${piVersion} · ${values.model} · extensions: ${extensionsLabel} · agent dir: ${agentDir ?? 'inherited'}`,
      onEvent,
    });
    passed += result.passed;
    failed += result.failed;
    ({ reportPath } = result);
  }

  process.stderr.write(`\nskill-evals: ${passed} passed, ${failed} failed\n`);
  if (reportPath !== undefined && reportPath !== '') {
    process.stderr.write(`skill-evals: report ${reportPath}\n`);
  }
  if (runs > 1) {
    process.stderr.write(formatRates(aggregate(outcomes)));
  }
  if (errored.length > 0) {
    process.stderr.write(
      `skill-evals: ${errored.length} run(s) errored:\n  ${errored.join('\n  ')}\n`,
    );
    return 1;
  }
  return 0;
}

let exitCode: number;
try {
  exitCode = await main();
} catch (error: unknown) {
  process.stderr.write(`skill-evals: ${error instanceof Error ? error.message : String(error)}\n`);
  if (error instanceof UsageError) {
    process.stderr.write(`\n${USAGE}`);
  }
  exitCode = USAGE_EXIT_CODE;
}
process.exit(exitCode);
