#!/usr/bin/env node
import { randomInt } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT } from '@devastion/harness';
import type { JsonObject } from '@devastion/harness';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { ask } from '../../src/ask.ts';
import {
  JUDGE_TOOLS,
  objectInText,
  readAgentInstructions,
  readJsonObject,
} from '../../src/grader.ts';
import { judgeSettings } from '../../src/settings.ts';
import { nextIteration, workspaceOf } from './run-benchmark.ts';

const ANALYZER_END = '# Analyzing Benchmark Results';

interface Side {
  iteration: string;
  config: string;
}

interface EvalMetadata {
  prompt: string;
  assertions: Array<string>;
}

function parseSide(spec: string, fallbackIteration: string): Side {
  const [first, second] = spec.split(':');
  return second === undefined
    ? { iteration: fallbackIteration, config: first ?? '' }
    : { iteration: first ?? '', config: second };
}

const label = (side: Side): string => `${side.iteration}:${side.config}`;

function metadataOf(evalDir: string): EvalMetadata {
  const metadata = readJsonObject(join(evalDir, 'eval_metadata.json')) ?? {};
  return {
    prompt: typeof metadata.prompt === 'string' ? metadata.prompt : '',
    assertions: Array.isArray(metadata.assertions)
      ? metadata.assertions.filter((a): a is string => typeof a === 'string')
      : [],
  };
}

function skillPathOf(skill: string, workspace: string, config: string): string {
  if (config === 'old_skill') {
    return join(workspace, 'skill-snapshot');
  }
  if (config === 'without_skill') {
    return '(no skill: this configuration ran without it)';
  }
  return join(ROOT, 'skills', skill);
}

async function runAgent(
  prompt: string,
  cwd: string,
  outputPath: string,
): Promise<JsonObject | undefined> {
  const answer = await ask(prompt, judgeSettings(), {
    cwd,
    tools: JUDGE_TOOLS,
  });
  return readJsonObject(outputPath) ?? objectInText(answer.text);
}

async function compareEval(options: {
  skill: string;
  workspace: string;
  evalName: string;
  a: Side;
  b: Side;
  run: number;
  outDir: string;
  analyze: boolean;
}): Promise<string | undefined> {
  const { workspace, evalName, a, b } = options;
  const runDir = (side: Side): string =>
    join(
      workspace,
      side.iteration,
      evalName,
      side.config,
      `run-${options.run}`,
    );
  if (
    !existsSync(join(runDir(a), 'outputs')) ||
    !existsSync(join(runDir(b), 'outputs'))
  ) {
    return undefined;
  }
  const swap = randomInt(2) === 1;
  const sides = { A: swap ? b : a, B: swap ? a : b };
  const evalOut = join(options.outDir, evalName);
  rmSync(evalOut, { recursive: true, force: true });
  mkdirSync(evalOut, { recursive: true });
  for (const [name, side] of Object.entries(sides)) {
    cpSync(join(runDir(side), 'outputs'), join(evalOut, name), {
      recursive: true,
    });
  }
  const metadata = metadataOf(join(workspace, a.iteration, evalName));
  const comparisonPath = join(evalOut, 'comparison.json');
  const comparison = await runAgent(
    [
      readAgentInstructions('comparator'),
      '',
      '---',
      '',
      '## Your inputs',
      '',
      `- **output_a_path**: ${join(evalOut, 'A')}`,
      `- **output_b_path**: ${join(evalOut, 'B')}`,
      `- **eval_prompt**: ${metadata.prompt}`,
      '- **expectations**:',
      ...metadata.assertions.map((text, index) => `  ${index + 1}. ${text}`),
      '',
      "Each output directory holds `final_answer.md` (the agent's final answer), `workspace_changes.txt` (its changes to the project) and `workspace/` (the project after the run).",
      `Your tools are ${JUDGE_TOOLS.join(', ')}; you cannot run commands. Write the result to ${comparisonPath}.`,
    ].join('\n'),
    evalOut,
    comparisonPath,
  );
  const winnerLetter =
    comparison?.winner === 'A' || comparison?.winner === 'B'
      ? comparison.winner
      : 'TIE';
  const winner = winnerLetter === 'TIE' ? undefined : sides[winnerLetter];
  writeFileSync(
    comparisonPath,
    `${JSON.stringify(
      {
        ...comparison,
        blind_mapping: { A: label(sides.A), B: label(sides.B) },
        winner_configuration: winner ? label(winner) : 'TIE',
      },
      null,
      2,
    )}\n`,
  );
  if (options.analyze && winner) {
    const loser = winner === sides.A ? sides.B : sides.A;
    const instructions = readAgentInstructions('analyzer');
    const analysisPath = join(evalOut, 'analysis.json');
    const analysis = await runAgent(
      [
        instructions.slice(0, instructions.indexOf(ANALYZER_END)).trimEnd(),
        '',
        '---',
        '',
        '## Your inputs',
        '',
        `- **winner**: ${winnerLetter}`,
        `- **winner_skill_path**: ${skillPathOf(options.skill, workspace, winner.config)}`,
        `- **winner_transcript_path**: ${join(runDir(winner), 'transcript.md')}`,
        `- **loser_skill_path**: ${skillPathOf(options.skill, workspace, loser.config)}`,
        `- **loser_transcript_path**: ${join(runDir(loser), 'transcript.md')}`,
        `- **comparison_result_path**: ${comparisonPath}`,
        `- **output_path**: ${analysisPath}`,
        '',
        `Your tools are ${JUDGE_TOOLS.join(', ')}; you cannot run commands.`,
      ].join('\n'),
      ROOT,
      analysisPath,
    );
    if (analysis) {
      writeFileSync(analysisPath, `${JSON.stringify(analysis, null, 2)}\n`);
    }
  }
  return winner ? label(winner) : 'TIE';
}

const USAGE = `usage: compare-blind.ts --skill NAME [--a [iteration-N:]CONFIG] [--b [iteration-N:]CONFIG]
                         [--run 1] [--no-analyze]

Blind A/B comparison (agents/comparator.md) of two configurations' outputs for
every eval both have, then the post-hoc analysis (agents/analyzer.md) of each
winner. --a defaults to with_skill and --b to the baseline, both in the latest
iteration. Results go to <workspace>/comparisons/<a>-vs-<b>/.`;

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      skill: { type: 'string' },
      a: { type: 'string', default: 'with_skill' },
      b: { type: 'string' },
      run: { type: 'string', default: '1' },
      'no-analyze': { type: 'boolean', default: false },
    },
  });
  const skill = values.skill;
  if (!skill) {
    throw new ScriptError(USAGE, 2);
  }
  const workspace = workspaceOf(skill);
  const latest = `iteration-${nextIteration(workspace) - 1}`;
  const a = parseSide(values.a, latest);
  const evalNames = existsSync(join(workspace, a.iteration))
    ? readdirSync(join(workspace, a.iteration))
        .filter((name) => name.startsWith('eval-'))
        .toSorted()
    : [];
  if (evalNames.length === 0) {
    throw new ScriptError(
      `no evals in ${join(workspace, a.iteration)}: run run-benchmark.ts first`,
    );
  }
  const baselineConfig =
    readdirSync(join(workspace, a.iteration, evalNames[0])).find(
      (name) => name === 'without_skill' || name === 'old_skill',
    ) ?? 'without_skill';
  const b = parseSide(values.b ?? baselineConfig, a.iteration);
  const outDir = join(
    workspace,
    'comparisons',
    `${label(a)}-vs-${label(b)}`.replaceAll(':', '_'),
  );
  const results = new Map<string, string>();
  for (const evalName of evalNames) {
    const winner = await compareEval({
      skill,
      workspace,
      evalName,
      a,
      b,
      run: Number(values.run),
      outDir,
      analyze: !values['no-analyze'],
    });
    if (winner !== undefined) {
      results.set(evalName, winner);
      process.stdout.write(`  ${evalName}: ${winner}\n`);
    }
  }
  if (results.size === 0) {
    throw new ScriptError(
      `no eval has outputs for both ${label(a)} and ${label(b)} in run-${values.run}`,
    );
  }
  const tally = (side: Side): number =>
    [...results.values()].filter((w) => w === label(side)).length;
  const summary = {
    a: label(a),
    b: label(b),
    a_wins: tally(a),
    b_wins: tally(b),
    ties: [...results.values()].filter((w) => w === 'TIE').length,
    winners: Object.fromEntries(results),
  };
  writeFileSync(
    join(outDir, 'summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  process.stdout.write(
    `\n${summary.a}: ${summary.a_wins} wins, ${summary.b}: ${summary.b_wins} wins, ${summary.ties} ties\nResults: ${relative(process.cwd(), outDir)}\n`,
  );
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
