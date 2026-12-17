import type { TriggerCase } from './fixtures.ts';
import type { Workspace } from './pi.ts';
import { started } from './runner.ts';
import type { Outcome, RunPrompt } from './runner.ts';

export type TriggerAttempt = { outcome: Outcome; selected: Array<string> };
export type TriggerResult = {
  skill: string;
  case: TriggerCase;
  repetitions: number;
  attempts: Array<TriggerAttempt>;
};

export type Observation = Omit<TriggerResult, 'attempts'> & {
  attempts: Array<{
    outcome: Pick<Outcome, 'status'>;
    selected: Array<string>;
  }>;
};

export function classify(result: Observation) {
  const completed = result.attempts.filter(
    ({ outcome }) => outcome.status === 'ok',
  );
  const hits = completed.filter(({ selected }) =>
    selected.includes(result.skill),
  ).length;
  const misses = completed.length - hits;
  const incomplete = result.repetitions - completed.length;
  const triggered = incomplete || hits === misses ? null : hits > misses;
  return {
    hits,
    misses,
    incomplete,
    triggered,
    pass: triggered === null ? null : triggered === result.case.should_trigger,
  };
}

export function triggerScores(results: ReadonlyArray<Observation>) {
  const counts = {
    truePositives: 0,
    trueNegatives: 0,
    falseTriggers: 0,
    missedTriggers: 0,
    inconclusive: 0,
    incompleteAttempts: 0,
  };
  for (const result of results) {
    const { triggered, incomplete } = classify(result);
    counts.incompleteAttempts += incomplete;
    if (triggered === null) {
      counts.inconclusive++;
    } else if (result.case.should_trigger) {
      if (triggered) {
        counts.truePositives++;
      } else {
        counts.missedTriggers++;
      }
    } else if (triggered) {
      counts.falseTriggers++;
    } else {
      counts.trueNegatives++;
    }
  }
  const { truePositives: tp, falseTriggers: fp, missedTriggers: fn } = counts;
  return {
    ...counts,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    f1: 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
  };
}

export async function triggerEval(
  workspace: Workspace,
  run: RunPrompt,
  options: {
    skill: string;
    cases: ReadonlyArray<TriggerCase>;
    repetitions: number;
    signal: AbortSignal;
  },
  results: Array<TriggerResult>,
) {
  const staged = [...workspace.skills.values()];
  const skills = staged.map(({ skill }) => skill);
  const files: Array<string> = [];
  for (const { skill, assets, references } of staged) {
    files.push(skill.filePath, ...assets, ...references);
  }
  const locations = new Map(
    skills.map(({ name, filePath }) => [filePath, name]),
  );

  const slots = options.cases.map((item) => {
    const result: TriggerResult = {
      skill: options.skill,
      case: item,
      repetitions: options.repetitions,
      attempts: [],
    };
    return {
      result,
      attempts: Array.from(
        { length: options.repetitions },
        (): TriggerAttempt | undefined => undefined,
      ),
    };
  });
  const settled = await Promise.allSettled(
    slots.flatMap((slot) =>
      slot.attempts.map(async (_, attempt) => {
        if (options.signal.aborted) {
          return;
        }
        const outcome = await run('solver', slot.result.case.query, {
          cwd: workspace.cwd,
          files,
          skills,
        });
        if (!started(outcome)) {
          return;
        }
        const selected = outcome.reads.flatMap((path) => {
          const name = locations.get(path);
          return name ? [name] : [];
        });
        slot.attempts[attempt] = { outcome, selected };
      }),
    ),
  );
  for (const slot of slots) {
    slot.result.attempts = slot.attempts.filter(
      (attempt) => attempt !== undefined,
    );

    if (slot.result.attempts.length) {
      results.push(slot.result);
    }
  }
  const failed = settled.find((outcome) => outcome.status === 'rejected');
  if (failed) {
    throw failed.reason;
  }
}
