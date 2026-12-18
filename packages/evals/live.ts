import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  initializeTelemetry,
  withSpan,
  withSpanAsync,
} from '@devastion/telemetry';
import type { Telemetry } from '@devastion/telemetry';
import type { Context } from '@opentelemetry/api';

import { concurrency } from './config.ts';
import { improveEval, splitCases } from './improve.ts';
import type { LiveOptions } from './options.ts';
import { stageSkills } from './pi.ts';
import type { Workspace } from './pi.ts';
import { qualityEval } from './quality.ts';
import type { QualityResult } from './quality.ts';
import {
  improvementSections,
  qualitySections,
  saveReport,
  saveResults,
  triggerSections,
} from './report.ts';
import type { ReportSection } from './report.ts';
import {
  connect,
  limiter,
  limits,
  planLine,
  promptRunner,
  watchInterrupt,
} from './runner.ts';
import type { Plan, RunPrompt } from './runner.ts';
import { triggerEval } from './triggers.ts';
import type { TriggerResult } from './triggers.ts';

function planRun(options: LiveOptions, count: number) {
  if (options.command === 'run') {
    return { solver: count * 2, grader: count, optimizer: 0 };
  }
  if (options.command === 'triggers') {
    return { solver: count * options.repetitions, grader: 0, optimizer: 0 };
  }
  const [suite] = options.suites;
  if (!suite) {
    throw new Error('Improve requires one evaluation suite');
  }
  const { training, heldOut } = splitCases(suite.cases, options.seed);
  return {
    solver:
      (training.length * (1 + options.iterations) + heldOut.length * 2) *
      options.repetitions,
    grader: 0,
    optimizer: options.iterations,
  };
}

function runBudget(options: LiveOptions) {
  const planned = options.suites.reduce(
    (sum, { cases }) => sum + cases.length,
    0,
  );
  const plan = planRun(options, planned);
  return { planned, plan, budget: planLine(options.model, plan) };
}

function stage(options: LiveOptions) {
  return stageSkills(
    options.command === 'run'
      ? options.suites.map(({ skill }) => skill)
      : options.skills,
  );
}

function approvalFor(options: LiveOptions, workspace: Workspace) {
  const hash = createHash('sha256').update(
    JSON.stringify([options, runBudget(options).plan, limits, concurrency()]),
  );
  for (const { skill, text, assets, references } of workspace.skills.values()) {
    hash.update(JSON.stringify([skill.name, text]));
    for (const path of [...assets, ...references].sort()) {
      hash.update(JSON.stringify(relative(workspace.cwd, path)));
      hash.update(createHash('sha256').update(readFileSync(path)).digest());
    }
  }
  return hash.digest('hex');
}

export function prepareRun(options: LiveOptions) {
  const workspace = stage(options);
  try {
    return { ...runBudget(options), approval: approvalFor(options, workspace) };
  } finally {
    workspace.close();
  }
}

export class PlanChanged extends Error {}

export async function collectSuites<T, R>(
  items: ReadonlyArray<T>,
  output: Array<R>,
  task: (item: T, results: Array<R>) => Promise<void>,
): Promise<void> {
  const groups = items.map((): Array<R> => []);
  const settled = await Promise.allSettled(
    items.map(async (item, index) => {
      const group = groups[index];
      if (group) {
        await task(item, group);
      }
    }),
  );
  for (const group of groups) {
    output.push(...group);
  }
  const failed = settled.find((result) => result.status === 'rejected');
  if (failed) {
    throw failed.reason;
  }
}

type RunView = {
  approval: string;
  progress: (message: string) => void;
  report: (id: string, status: 'complete' | 'incomplete' | 'cancelled') => void;
};

export async function live(
  options: LiveOptions,
  confirm?: () => Promise<boolean | undefined>,
  view?: RunView,
): Promise<number> {
  const { planned, plan, budget } = runBudget(options);
  const approval = view
    ? view.approval
    : confirm
      ? prepareRun(options).approval
      : undefined;
  if (confirm) {
    process.stdout.write(
      `\n${options.command}: ${options.suites.length} skill(s), ${planned} case(s)\n`,
    );
  }
  if (!view) {
    process.stdout.write(budget);
  }
  if (confirm) {
    const approved = await confirm();
    if (!approved) {
      return approved === false ? 0 : 130;
    }
  }
  const telemetry = view ? undefined : await initializeTelemetry();
  return withSpanAsync(
    telemetry,
    'harness.evaluation.run',
    (parent) =>
      runEvaluation(options, planned, plan, telemetry, parent, view, approval),
    {
      outcome: (code) => {
        if (code === 130) {
          return 'cancelled';
        }
        return code === 0 ? 'ok' : 'error';
      },
    },
  );
}

async function runEvaluation(
  options: LiveOptions,
  planned: number,
  plan: Plan,
  telemetry: Telemetry | undefined,
  parent: Context,
  view: RunView | undefined,
  approval: string | undefined,
): Promise<number> {
  const interrupt = watchInterrupt();
  const { signal } = interrupt;
  const startedAt = new Date().toISOString();
  try {
    const descriptions = new Map<string, string>();
    const skillHashes = new Map<string, string>();
    const fixtures = createHash('sha256');
    if (options.command === 'run' && options.component) {
      fixtures.update(JSON.stringify(['component', options.component]));
    }
    for (const { skill, cases } of options.suites) {
      fixtures.update(JSON.stringify([skill.name, cases]));
    }
    const quality: Array<QualityResult> = [];
    const triggers: Array<TriggerResult> = [];
    let evaluation:
      | {
          summary: Array<string>;
          sections: Array<ReportSection>;
          incomplete: boolean;
        }
      | undefined;
    let failure: { error: unknown; setup: boolean } | undefined;
    let setup = true;
    const { stderr } = process;
    const maxSessions = plan.solver + plan.grader + plan.optimizer;
    const pool = limiter(concurrency());
    let done = 0;
    let phase = 'Setting up model';
    const runStarted = performance.now();
    const showProgress = () => {
      const elapsed = Math.floor((performance.now() - runStarted) / 1000);
      const message = `${elapsed}s | ${signal.aborted ? 'Cancelling' : phase}`;
      if (view) {
        view.progress(message);
        return;
      }
      if (stderr.isTTY) {
        stderr.cursorTo(0);
        stderr.clearLine(0);
        stderr.write(message.slice(0, Math.max(0, stderr.columns - 1)));
      } else {
        stderr.write(`${message}\n`);
      }
    };
    const progress = setInterval(
      showProgress,
      stderr.isTTY ? 1000 : 10_000,
    ).unref();
    try {
      showProgress();
      signal.throwIfAborted();
      const workspace = withSpan(
        telemetry,
        'harness.skill.resolve',
        () => stage(options),
        { parent, signal },
      );
      try {
        if (
          approval !== undefined &&
          approvalFor(options, workspace) !== approval
        ) {
          throw new PlanChanged(
            'Evaluation inputs changed. Review the plan again.',
          );
        }
        for (const {
          skill,
          text,
          assets,
          references,
        } of workspace.skills.values()) {
          descriptions.set(skill.name, skill.description);
          skillHashes.set(
            skill.name,
            createHash('sha256').update(text).digest('hex'),
          );
          for (const path of [...assets, ...references].sort()) {
            fixtures.update(JSON.stringify(relative(workspace.cwd, path)));
            fixtures.update(
              createHash('sha256').update(readFileSync(path)).digest(),
            );
          }
        }
        const { runtime, model } = await connect(
          options.model,
          workspace,
          signal,
        );
        signal.throwIfAborted();
        const runPrompt = promptRunner(
          workspace,
          runtime,
          model,
          signal,
          plan,
          telemetry ? { telemetry, parent } : undefined,
        );
        const status = () => {
          if (signal.aborted) {
            return;
          }
          phase = `${done}/${maxSessions} sessions done, ${pool.active} running`;
          showProgress();
        };
        const run: RunPrompt = (role, prompt, input) =>
          pool.run(async () => {
            status();
            try {
              return await runPrompt(role, prompt, input);
            } finally {
              done++;
              status();
            }
          });
        setup = false;
        status();
        switch (options.command) {
          case 'run':
            await collectSuites(options.suites, quality, (suite, results) =>
              qualityEval(
                workspace,
                run,
                suite,
                results,
                signal,
                options.component,
              ),
            );
            break;
          case 'triggers':
            await collectSuites(
              options.suites,
              triggers,
              ({ skill, cases }, results) =>
                triggerEval(
                  workspace,
                  run,
                  {
                    skill: skill.name,
                    cases,
                    repetitions: options.repetitions,
                    signal,
                  },
                  results,
                ),
            );
            break;
          case 'improve': {
            const [suite] = options.suites;
            if (!suite) {
              throw new Error('Improve requires one evaluation suite');
            }
            const result = await improveEval(
              workspace,
              run,
              {
                skill: suite.skill.name,
                cases: suite.cases,
                seed: options.seed,
                repetitions: options.repetitions,
                iterations: options.iterations,
                signal,
              },
              (partial) => {
                evaluation = improvementSections(partial);
              },
            );
            evaluation = improvementSections(result);
            break;
          }
        }
      } finally {
        workspace.close();
      }
    } catch (error) {
      if (error instanceof PlanChanged) {
        throw error;
      }
      failure = { error, setup };
    } finally {
      clearInterval(progress);
      if (!view && stderr.isTTY) {
        stderr.cursorTo(0);
        stderr.clearLine(0);
      }
    }
    if (options.command === 'run') {
      evaluation = qualitySections(quality, planned, options.component);
    } else if (options.command === 'triggers') {
      evaluation = triggerSections(triggers, planned);
    }
    evaluation ??= { summary: [], sections: [], incomplete: true };
    const { summary, sections } = evaluation;
    const finished =
      evaluation.incomplete || failure ? 'incomplete' : 'complete';
    const execution = signal.aborted ? 'cancelled' : finished;
    if (execution === 'cancelled') {
      summary.push(
        setup
          ? 'Interrupted before starting any cases'
          : 'Interrupted during evaluation',
      );
    } else if (failure) {
      summary.push(
        failure.setup
          ? 'Evaluation setup failed'
          : 'Execution stopped due to a runner error',
      );
    }
    const { path: report, status } = (view ? saveResults : saveReport)({
      version: 1,
      command: options.command,
      model: options.model,
      startedAt,
      status: execution,
      summary,
      sections,
      settings: {
        fixtureHash: `v2:${fixtures.digest('hex')}`,
        skillHashes: Object.fromEntries(skillHashes),
        descriptions: Object.fromEntries(descriptions),
        models: {
          solver: options.model,
          grader: options.model,
          optimizer: options.model,
        },
        plan,
        limits,
        skills: options.suites.map(({ skill }) => skill.name),
        ...(options.command === 'run'
          ? { component: options.component }
          : { repetitions: options.repetitions }),
        ...(options.command === 'improve'
          ? { iterations: options.iterations, seed: options.seed }
          : null),
      },
    });
    if (status !== execution) {
      summary.push(
        'Case metadata exceeds the analysis limit. See results.full.json.',
      );
    }
    if (view) {
      view.report(report, status);
    } else {
      process.stdout.write(
        `${status}: ${summary.join('\n')}\nReport: ${report}\n`,
      );
    }
    if (status === 'cancelled') {
      return 130;
    }
    if (failure) {
      if (failure.setup) {
        throw failure.error instanceof Error
          ? failure.error
          : new Error(String(failure.error), { cause: failure.error });
      }
      throw new Error(
        'Evaluation runner failed; see saved report for partial results',
        {
          cause: failure.error,
        },
      );
    }
    return status === 'incomplete' ? 1 : 0;
  } finally {
    interrupt.close();
  }
}
