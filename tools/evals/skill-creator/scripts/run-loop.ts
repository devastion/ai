#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { userPath } from '../../src/paths.ts';
import { openInBrowser } from '../../src/open.ts';
import { generateHtml } from './generate-report.ts';
import type {
  HistoryItem,
  LoopOutput,
  QueryResult,
} from './generate-report.ts';
import { improveDescription } from './improve-description.ts';
import type { Attempt } from './improve-description.ts';
import {
  applyModelOptions,
  loadEvalSet,
  printQueryResults,
  resolveSkillPath,
  runEval,
} from './run-eval.ts';
import type { EvalItem } from './run-eval.ts';
import { parseSkillMd } from './utils.ts';

const TRAIN_SPLIT = 'train';
const TEST_SPLIT = 'validation';

export function splitEvalSet(
  evalSet: ReadonlyArray<EvalItem>,
): [train: Array<EvalItem>, test: Array<EvalItem>] {
  const missing = evalSet.filter(
    (item) => item.split !== TRAIN_SPLIT && item.split !== TEST_SPLIT,
  );
  if (missing.length > 0) {
    throw new ScriptError(
      `every query needs "split": "${TRAIN_SPLIT}" or "${TEST_SPLIT}"; these have none: ${missing
        .map((item) => JSON.stringify(item.query.slice(0, 60)))
        .join(', ')}`,
    );
  }
  return [
    evalSet.filter((item) => item.split === TRAIN_SPLIT),
    evalSet.filter((item) => item.split === TEST_SPLIT),
  ];
}

const formatPercent = (value: number): string => `${Math.round(value * 100)}%`;

function printEvalStats(
  label: string,
  results: ReadonlyArray<QueryResult>,
  elapsed: number,
): void {
  const pos = results.filter((r) => r.should_trigger);
  const neg = results.filter((r) => !r.should_trigger);
  const tp = pos.reduce((sum, r) => sum + r.triggers, 0);
  const fn = pos.reduce((sum, r) => sum + r.runs, 0) - tp;
  const fp = neg.reduce((sum, r) => sum + r.triggers, 0);
  const tn = neg.reduce((sum, r) => sum + r.runs, 0) - fp;
  const total = tp + tn + fp + fn;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const accuracy = total > 0 ? (tp + tn) / total : 0;
  process.stderr.write(
    `${label}: ${tp + tn}/${total} correct, precision=${formatPercent(precision)} recall=${formatPercent(recall)} accuracy=${formatPercent(accuracy)} (${elapsed.toFixed(1)}s)\n`,
  );
  printQueryResults(results, 60);
}

function summaryOf(results: ReadonlyArray<QueryResult>) {
  const passed = results.filter((r) => r.pass).length;
  return { passed, failed: results.length - passed, total: results.length };
}

function bestBy(
  history: ReadonlyArray<HistoryItem>,
  score: (item: HistoryItem) => number,
): HistoryItem {
  let best = history[0];
  for (const item of history) {
    if (score(item) > score(best)) {
      best = item;
    }
  }
  return best;
}

export async function runLoop(options: {
  evalSet: ReadonlyArray<EvalItem>;
  skillPath: string;
  descriptionOverride?: string | undefined;
  numWorkers: number;
  timeout: number;
  maxIterations: number;
  runsPerQuery: number;
  triggerThreshold: number;
  verbose: boolean;
  liveReportPath?: string | undefined;
  logDir?: string | undefined;
}): Promise<LoopOutput> {
  const { verbose } = options;
  const log = (line: string): void => {
    if (verbose) {
      process.stderr.write(`${line}\n`);
    }
  };
  const {
    name,
    description: originalDescription,
    content,
  } = parseSkillMd(options.skillPath);
  let currentDescription = options.descriptionOverride ?? originalDescription;
  const [trainSet, testSet] = splitEvalSet(options.evalSet);
  log(
    `Split: ${trainSet.length} train, ${testSet.length} test (from the split field)`,
  );
  const holdout =
    options.evalSet.length === 0 ? 0 : testSet.length / options.evalSet.length;

  const history: Array<HistoryItem> = [];
  let exitReason = 'unknown';

  for (let iteration = 1; iteration <= options.maxIterations; iteration += 1) {
    log(`\n${'='.repeat(60)}`);
    log(`Iteration ${iteration}/${options.maxIterations}`);
    log(`Description: ${currentDescription}`);
    log('='.repeat(60));

    const t0 = performance.now();
    const allResults = await runEval({
      evalSet: [...trainSet, ...testSet],
      skillName: name,
      description: currentDescription,
      numWorkers: options.numWorkers,
      timeout: options.timeout,
      runsPerQuery: options.runsPerQuery,
      triggerThreshold: options.triggerThreshold,
    });
    const evalElapsed = (performance.now() - t0) / 1000;

    const trainQueries = new Set(trainSet.map((q) => q.query));
    const trainResults = allResults.results.filter((r) =>
      trainQueries.has(r.query),
    );
    const testResults = allResults.results.filter(
      (r) => !trainQueries.has(r.query),
    );
    const trainSummary = summaryOf(trainResults);
    const testSummary = testSet.length > 0 ? summaryOf(testResults) : undefined;

    history.push({
      iteration,
      description: currentDescription,
      train_passed: trainSummary.passed,
      train_failed: trainSummary.failed,
      train_total: trainSummary.total,
      train_results: trainResults,
      test_passed: testSummary?.passed ?? null,
      test_failed: testSummary?.failed ?? null,
      test_total: testSummary?.total ?? null,
      test_results: testSummary ? testResults : null,
      passed: trainSummary.passed,
      failed: trainSummary.failed,
      total: trainSummary.total,
      results: trainResults,
    });

    if (options.liveReportPath) {
      writeFileSync(
        options.liveReportPath,
        generateHtml(
          {
            original_description: originalDescription,
            best_description: currentDescription,
            best_score: 'in progress',
            iterations_run: history.length,
            holdout,
            train_size: trainSet.length,
            test_size: testSet.length,
            history,
          },
          true,
          name,
        ),
      );
    }

    if (verbose) {
      printEvalStats('Train', trainResults, evalElapsed);
      if (testSummary) {
        printEvalStats('Test ', testResults, 0);
      }
    }

    if (trainSummary.failed === 0) {
      exitReason = `all_passed (iteration ${iteration})`;
      log(`\nAll train queries passed on iteration ${iteration}!`);
      break;
    }
    if (iteration === options.maxIterations) {
      exitReason = `max_iterations (${options.maxIterations})`;
      log(`\nMax iterations reached (${options.maxIterations}).`);
      break;
    }

    log('\nImproving description...');
    const t1 = performance.now();
    const blindedHistory: Array<Attempt> = history.map((h) => ({
      description: h.description,
      train_passed: h.train_passed,
      train_total: h.train_total,
      passed: h.passed,
      failed: h.failed,
      total: h.total,
      results: h.results,
    }));
    const newDescription = await improveDescription({
      skillName: name,
      skillContent: content,
      currentDescription,
      evalResults: { results: trainResults, summary: trainSummary },
      history: blindedHistory,
      ...(options.logDir && { logDir: options.logDir }),
      iteration,
    });
    log(
      `Proposed (${((performance.now() - t1) / 1000).toFixed(1)}s): ${newDescription}`,
    );
    currentDescription = newDescription;
  }

  const best =
    testSet.length > 0
      ? bestBy(history, (h) => h.test_passed ?? 0)
      : bestBy(history, (h) => h.train_passed);
  const bestScore =
    testSet.length > 0
      ? `${best.test_passed}/${best.test_total}`
      : `${best.train_passed}/${best.train_total}`;
  log(`\nExit reason: ${exitReason}`);
  log(`Best score: ${bestScore} (iteration ${best.iteration})`);

  return {
    exit_reason: exitReason,
    original_description: originalDescription,
    best_description: best.description,
    best_score: bestScore,
    best_train_score: `${best.train_passed}/${best.train_total}`,
    best_test_score:
      testSet.length > 0 ? `${best.test_passed}/${best.test_total}` : null,
    final_description: currentDescription,
    iterations_run: history.length,
    holdout,
    train_size: trainSet.length,
    test_size: testSet.length,
    history,
  };
}

const pad = (n: number): string => String(n).padStart(2, '0');

const timestamp = (date: Date, dateSep: string, sep: string): string => {
  return `${date.getFullYear()}${dateSep}${pad(date.getMonth() + 1)}${dateSep}${pad(date.getDate())}${sep}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
};

const USAGE = `usage: run-loop.ts --skill-path PATH [--eval-set FILE] [--description TEXT]
                   [--num-workers 10] [--timeout 30] [--max-iterations 5]
                   [--runs-per-query 3] [--trigger-threshold 0.5]
                   [--provider NAME] [--model ID] [--report auto|none|PATH]
                   [--results-dir DIR] [--verbose]

Run the eval + improve loop. --eval-set defaults to <skill-path>/evals/triggers.json;
each query's "split" ("train" or "validation") decides train and held-out test.`;

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      'eval-set': { type: 'string' },
      'skill-path': { type: 'string' },
      description: { type: 'string' },
      'num-workers': { type: 'string', default: '10' },
      timeout: { type: 'string', default: '30' },
      'max-iterations': { type: 'string', default: '5' },
      'runs-per-query': { type: 'string', default: '3' },
      'trigger-threshold': { type: 'string', default: '0.5' },
      provider: { type: 'string' },
      model: { type: 'string' },
      verbose: { type: 'boolean', default: false },
      report: { type: 'string', default: 'auto' },
      'results-dir': { type: 'string' },
    },
  });
  if (!values['skill-path']) {
    throw new ScriptError(USAGE, 2);
  }
  applyModelOptions(values);
  const skillPath = resolveSkillPath(values['skill-path']);
  const evalSet = loadEvalSet(
    userPath(values['eval-set'] ?? join(skillPath, 'evals', 'triggers.json')),
  );
  const { name } = parseSkillMd(skillPath);

  let liveReportPath: string | undefined;
  if (values.report !== 'none') {
    liveReportPath =
      values.report === 'auto'
        ? join(
            tmpdir(),
            `skill_description_report_${basename(skillPath)}_${timestamp(new Date(), '', '_')}.html`,
          )
        : userPath(values.report);
    writeFileSync(
      liveReportPath,
      "<html><body><h1>Starting optimization loop...</h1><meta http-equiv='refresh' content='5'></body></html>",
    );
    openInBrowser(liveReportPath);
  }

  let resultsDir: string | undefined;
  if (values['results-dir']) {
    resultsDir = join(
      userPath(values['results-dir']),
      timestamp(new Date(), '-', '_'),
    );
    mkdirSync(resultsDir, { recursive: true });
  }
  const logDir = resultsDir ? join(resultsDir, 'logs') : undefined;

  const output = await runLoop({
    evalSet,
    skillPath,
    descriptionOverride: values.description,
    numWorkers: Number(values['num-workers']),
    timeout: Number(values.timeout),
    maxIterations: Number(values['max-iterations']),
    runsPerQuery: Number(values['runs-per-query']),
    triggerThreshold: Number(values['trigger-threshold']),
    verbose: values.verbose,
    liveReportPath,
    logDir,
  });

  const jsonOutput = JSON.stringify(output, null, 2);
  process.stdout.write(`${jsonOutput}\n`);
  if (resultsDir) {
    writeFileSync(join(resultsDir, 'results.json'), jsonOutput);
  }
  if (liveReportPath) {
    writeFileSync(liveReportPath, generateHtml(output, false, name));
    process.stderr.write(`\nReport: ${liveReportPath}\n`);
  }
  if (resultsDir && liveReportPath) {
    writeFileSync(
      join(resultsDir, 'report.html'),
      generateHtml(output, false, name),
    );
  }
  if (resultsDir) {
    process.stderr.write(`Results saved to: ${resultsDir}\n`);
  }
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
