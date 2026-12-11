#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isJsonObject, resolveAgent, ROOT, str } from '@devastion/harness';
import type { JsonObject } from '@devastion/harness';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { userPath } from '../../src/paths.ts';
import { agentWithSkill } from '../../src/agent-copy.ts';
import { appendTriggerHistory } from '../../src/history.ts';
import { pool } from '../../src/pool.ts';
import { executeRun } from '../../src/run.ts';
import { append, initRepo } from '../../src/setup.ts';
import { settings } from '../../src/settings.ts';
import type { QueryResult } from './generate-report.ts';
import { parseSkillMd } from './utils.ts';

export interface EvalItem {
  query: string;
  should_trigger: boolean;
  split?: string;
}

export interface EvalOutput {
  skill_name: string;
  description: string;
  results: Array<QueryResult>;
  summary: { total: number; passed: number; failed: number; errored?: number };
}

const FIXTURE = join(import.meta.dirname, '..', '..', 'fixtures', 'project');
const SETUP = [
  ...initRepo(),
  'git checkout -q -b feature',
  append('src/cart.js', 'export const isEmpty = () => items.length === 0;'),
  'git commit -qam "Add isEmpty"',
  append('src/cart.js', 'export const clear = () => { items.length = 0; };'),
  'git add src/cart.js',
];
const READ_TOOL = 'read';

export function commandContent(
  skillName: string,
  cleanName: string,
  description: string,
): string {
  const indented = description.split('\n').join('\n  ');
  return `---\nname: ${cleanName}\ndescription: |\n  ${indented}\n---\n\n# ${skillName}\n\nThis skill handles: ${description}\n`;
}

export interface TriggerDetector {
  feed: (stdout: string) => boolean;
  result: () => boolean;
  decided: () => boolean;
}

export function triggerDetector(cleanName: string): TriggerDetector {
  let offset = 0;
  let pendingTool: string | undefined;
  let accumulated = '';
  let decided: boolean | undefined;

  const handle = (event: JsonObject): boolean | undefined => {
    if (event.type === 'message_update') {
      const update = event.assistantMessageEvent;
      if (!isJsonObject(update)) {
        return undefined;
      }
      if (update.type === 'toolcall_start') {
        if (update.toolName === READ_TOOL) {
          pendingTool = READ_TOOL;
          accumulated = '';
          return undefined;
        }
        return false;
      }
      if (update.type === 'toolcall_delta' && pendingTool) {
        accumulated += str(update.delta) ?? '';
        return accumulated.includes(cleanName) ? true : undefined;
      }
      if (update.type === 'toolcall_end' && pendingTool) {
        const toolCall = update.toolCall;
        const full = isJsonObject(toolCall)
          ? JSON.stringify(toolCall.arguments ?? {})
          : '';
        return `${accumulated}${full}`.includes(cleanName);
      }
      return undefined;
    }
    if (
      event.type === 'message_end' &&
      isJsonObject(event.message) &&
      event.message.role === 'assistant'
    ) {
      if (pendingTool) {
        return accumulated.includes(cleanName);
      }
      const content = Array.isArray(event.message.content)
        ? event.message.content
        : [];
      for (const item of content) {
        if (!isJsonObject(item) || item.type !== 'toolCall') {
          continue;
        }
        const args = isJsonObject(item.arguments) ? item.arguments : {};
        return (
          item.name === READ_TOOL && String(args.path ?? '').includes(cleanName)
        );
      }
      return false;
    }
    if (event.type === 'agent_end') {
      return false;
    }
    return undefined;
  };

  return {
    feed(stdout) {
      if (decided !== undefined) {
        return true;
      }
      const end = stdout.lastIndexOf('\n');
      if (end < offset) {
        return false;
      }
      const lines = stdout.slice(offset, end).split('\n');
      offset = end + 1;
      for (const line of lines) {
        if (!line.trim().startsWith('{')) {
          continue;
        }
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isJsonObject(event)) {
          continue;
        }
        const verdict = handle(event);
        if (verdict !== undefined) {
          decided = verdict;
          return true;
        }
      }
      return false;
    },
    result: () => decided ?? false,
    decided: () => decided !== undefined,
  };
}

export async function runSingleQuery(
  query: string,
  skillName: string,
  skillDescription: string,
  timeout: number,
): Promise<boolean | undefined> {
  const uniqueId = randomUUID().replaceAll('-', '').slice(0, 8);
  const cleanName = `${skillName}-skill-${uniqueId}`;
  const detector = triggerDetector(cleanName);
  const outcome = await executeRun({
    name: `trigger-${skillName}`,
    agent: agentWithSkill(resolveAgent(settings().agent), skillName),
    prompt: query,
    fixtureDir: FIXTURE,
    setup: SETUP,
    homeFiles: {
      [`${cleanName}/SKILL.md`]: commandContent(
        skillName,
        cleanName,
        skillDescription,
      ),
    },
    skills: [cleanName],
    stopWhen: (stdout) => detector.feed(stdout),
    timeoutMs: timeout * 1000,
  });
  detector.feed(`${outcome.proc.stdout}\n`);
  const { transcript } = outcome;
  if (
    !detector.decided() &&
    (transcript.providerError !== undefined ||
      transcript.usage.totalTokens === 0)
  ) {
    return undefined;
  }
  return detector.result();
}

export async function runEval(options: {
  evalSet: ReadonlyArray<EvalItem>;
  skillName: string;
  description: string;
  numWorkers: number;
  timeout: number;
  runsPerQuery?: number;
  triggerThreshold?: number;
}): Promise<EvalOutput> {
  const runsPerQuery = options.runsPerQuery ?? 1;
  const threshold = options.triggerThreshold ?? 0.5;
  const jobs = options.evalSet.flatMap((item) =>
    Array.from({ length: runsPerQuery }, () => item),
  );
  const outcomes = await pool(jobs, options.numWorkers, async (item) => {
    try {
      return await runSingleQuery(
        item.query,
        options.skillName,
        options.description,
        options.timeout,
      );
    } catch (error) {
      process.stderr.write(
        `Warning: query failed: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      return false;
    }
  });
  const queryTriggers = new Map<string, Array<boolean>>();
  const queryItems = new Map<string, EvalItem>();
  let errored = 0;
  for (const [index, item] of jobs.entries()) {
    queryItems.set(item.query, item);
    const list = queryTriggers.get(item.query) ?? [];
    const outcome = outcomes[index];
    if (outcome === undefined) {
      errored += 1;
    } else {
      list.push(outcome);
    }
    queryTriggers.set(item.query, list);
  }
  if (errored > 0) {
    process.stderr.write(
      `Warning: ${errored} errored run(s) (no model output or a provider error) left out of the trigger rates\n`,
    );
  }
  const results: Array<QueryResult> = [];
  for (const [query, triggers] of queryTriggers) {
    const item = queryItems.get(query)!;
    const count = triggers.filter(Boolean).length;
    const triggerRate = triggers.length === 0 ? 0 : count / triggers.length;
    results.push({
      query,
      should_trigger: item.should_trigger,
      trigger_rate: triggerRate,
      triggers: count,
      runs: triggers.length,
      pass:
        triggers.length > 0 &&
        (item.should_trigger
          ? triggerRate >= threshold
          : triggerRate < threshold),
    });
  }
  const passed = results.filter((r) => r.pass).length;
  return {
    skill_name: options.skillName,
    description: options.description,
    results,
    summary: {
      total: results.length,
      passed,
      failed: results.length - passed,
      ...(errored > 0 && { errored }),
    },
  };
}

export function loadEvalSet(file: string): Array<EvalItem> {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(value)) {
    throw new ScriptError(`${file} is not a JSON array of eval queries`);
  }
  return value.map((item, index) => {
    if (
      !isJsonObject(item) ||
      typeof item.query !== 'string' ||
      typeof item.should_trigger !== 'boolean'
    ) {
      throw new ScriptError(
        `${file}[${index}] needs a string "query" and a boolean "should_trigger"`,
      );
    }
    return {
      query: item.query,
      should_trigger: item.should_trigger,
      ...(typeof item.split === 'string' && { split: item.split }),
    };
  });
}

export function applyModelOptions(values: {
  provider?: string | undefined;
  model?: string | undefined;
}): void {
  if (values.provider) {
    process.env.EVAL_PROVIDER = values.provider;
  }
  if (values.model) {
    process.env.EVAL_MODEL = values.model;
  }
}

export function resolveSkillPath(path: string): string {
  const bundled = join(ROOT, 'skills', path);
  const skillPath =
    !existsSync(userPath(path)) && existsSync(bundled)
      ? bundled
      : userPath(path);
  if (!existsSync(join(skillPath, 'SKILL.md'))) {
    throw new ScriptError(`No SKILL.md found at ${skillPath}`);
  }
  return skillPath;
}

export const printQueryResults = (
  results: ReadonlyArray<QueryResult>,
  width: number,
): void => {
  for (const r of results) {
    process.stderr.write(
      `  [${r.pass ? 'PASS' : 'FAIL'}] rate=${r.triggers}/${r.runs} expected=${r.should_trigger ? 'True' : 'False'}: ${r.query.slice(0, width)}\n`,
    );
  }
};

const USAGE = `usage: run-eval.ts --skill-path PATH [--eval-set FILE] [--description TEXT]
                   [--num-workers 10] [--timeout 30] [--runs-per-query 3]
                   [--trigger-threshold 0.5] [--provider NAME] [--model ID]
                   [--no-history] [--verbose]

Run trigger evaluation for a skill description. --eval-set defaults to
<skill-path>/evals/triggers.json.`;

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      'eval-set': { type: 'string' },
      'skill-path': { type: 'string' },
      description: { type: 'string' },
      'num-workers': { type: 'string', default: '10' },
      timeout: { type: 'string', default: '30' },
      'runs-per-query': { type: 'string', default: '3' },
      'trigger-threshold': { type: 'string', default: '0.5' },
      provider: { type: 'string' },
      model: { type: 'string' },
      'no-history': { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
    },
  });
  if (!values['skill-path']) {
    throw new ScriptError(USAGE, 2);
  }
  applyModelOptions(values);
  const skillPath = resolveSkillPath(values['skill-path']);
  const evalSetFile = userPath(
    values['eval-set'] ?? join(skillPath, 'evals', 'triggers.json'),
  );
  const evalSet = loadEvalSet(evalSetFile);
  const { name, description: original } = parseSkillMd(skillPath);
  const description = values.description ?? original;
  if (values.verbose) {
    process.stderr.write(`Evaluating: ${description}\n`);
  }
  const output = await runEval({
    evalSet,
    skillName: name,
    description,
    numWorkers: Number(values['num-workers']),
    timeout: Number(values.timeout),
    runsPerQuery: Number(values['runs-per-query']),
    triggerThreshold: Number(values['trigger-threshold']),
  });
  if (values.verbose) {
    const { summary } = output;
    process.stderr.write(
      `Results: ${summary.passed}/${summary.total} passed\n`,
    );
    printQueryResults(output.results, 70);
  }
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  if (
    !values['no-history'] &&
    values.description === undefined &&
    values['eval-set'] === undefined
  ) {
    await appendTriggerHistory({
      skill: basename(skillPath),
      skillPath,
      evalSet,
      output,
    });
  }
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
