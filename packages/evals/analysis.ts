import { Type } from 'typebox';
import type { Static } from 'typebox';
import { Check } from 'typebox/value';

import { classify, triggerScores } from './triggers.ts';
import type { Observation } from './triggers.ts';

const name = Type.String({ pattern: '^[a-z0-9][a-z0-9-]*$' });
const outcome = Type.Object({
  status: Type.Union([
    Type.Literal('ok'),
    Type.Literal('error'),
    Type.Literal('timeout'),
    Type.Literal('cancelled'),
  ]),
  durationMs: Type.Number({ minimum: 0 }),
  tokens: Type.Optional(Type.Object({ total: Type.Number({ minimum: 0 }) })),
  cost: Type.Optional(Type.Number({ minimum: 0 })),
});
const verdict = Type.Object({ pass: Type.Boolean() });
const quality = Type.Object({
  skill: name,
  case: Type.Object({
    id: Type.Integer(),
    prompt: Type.String(),
    expected_output: Type.String(),
  }),
  withSkill: outcome,
  withoutSkill: outcome,
  grade: Type.Optional(outcome),
  verdicts: Type.Optional(
    Type.Object({ withSkill: verdict, withoutSkill: verdict }),
  ),
});
const trigger = Type.Object({
  skill: name,
  case: Type.Object({ query: Type.String(), should_trigger: Type.Boolean() }),
  repetitions: Type.Integer({ minimum: 1, maximum: 25 }),
  attempts: Type.Array(Type.Object({ outcome, selected: Type.Array(name) })),
});
const trials = Type.Array(
  Type.Object({ description: Type.String(), results: Type.Array(trigger) }),
);
const improvement = Type.Object({
  skill: name,
  training: trials,
  heldOut: trials,
  proposals: Type.Array(Type.Object({ outcome })),
  recommendation: Type.String(),
});
const metadata = Type.Object({
  model: Type.String(),
  status: Type.String(),
  settings: Type.Object({
    component: Type.Optional(
      Type.Union([Type.Literal('instructions'), Type.Literal('references')]),
    ),
    fixtureHash: Type.Optional(Type.String()),
    skillHashes: Type.Optional(Type.Record(Type.String(), Type.String())),
    descriptions: Type.Optional(Type.Record(Type.String(), Type.String())),
    repetitions: Type.Optional(Type.Integer()),
    iterations: Type.Optional(Type.Integer()),
    seed: Type.Optional(Type.Integer()),
    limits: Type.Optional(Type.Object({})),
  }),
  sections: Type.Array(Type.Object({ evidence: Type.Unknown() })),
});

type Case = { group: string; label: string; pass: boolean | null };
type Session = Static<typeof outcome>;

function clean(text: string) {
  return text.replaceAll(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' ');
}

function analyze(data: unknown) {
  if (!Check(metadata, data) || !('command' in data)) {
    throw new Error('Invalid saved run metadata');
  }
  const cases = new Map<string, Case>();
  const sessions: Array<Session> = [];
  const observations: Array<Observation> = [];
  const descriptions = new Map(
    Object.entries(data.settings.descriptions ?? {}),
  );
  for (const skill of descriptions.keys()) {
    if (!Check(name, skill)) {
      throw new Error('Invalid saved skill name');
    }
  }
  function record(key: Array<unknown>, item: Case) {
    const id = JSON.stringify(key);
    if (cases.has(id)) {
      throw new Error('Duplicate case in saved run');
    }
    cases.set(id, item);
  }
  function observe(item: Static<typeof trigger>) {
    if (item.attempts.length > item.repetitions) {
      throw new Error('Invalid attempt count');
    }
    const {
      skill,
      case: { query, should_trigger },
    } = item;
    record([skill, query, should_trigger], {
      group: skill,
      label: `${skill}: ${clean(query)}`,
      pass: classify(item).pass,
    });
    observations.push(item);
  }
  for (const { evidence } of data.sections) {
    if (data.command === 'run' && Check(quality, evidence)) {
      const { skill, case: task, grade, verdicts } = evidence;
      if (grade) {
        sessions.push(grade);
      }
      for (const arm of ['withSkill', 'withoutSkill'] as const) {
        sessions.push(evidence[arm]);
        const complete =
          grade?.status === 'ok' &&
          evidence.withSkill.status === 'ok' &&
          evidence.withoutSkill.status === 'ok';
        const label = data.settings.component
          ? `${arm === 'withSkill' ? 'with' : 'without'} ${data.settings.component}`
          : arm;
        record([skill, task.id, task.prompt, task.expected_output, arm], {
          group: `${skill} ${label}`,
          label: `${skill} #${task.id} ${label}`,
          pass: complete ? (verdicts?.[arm].pass ?? null) : null,
        });
      }
    } else if (data.command === 'triggers' && Check(trigger, evidence)) {
      observe(evidence);
      sessions.push(...evidence.attempts.map(({ outcome }) => outcome));
    } else if (data.command === 'improve' && Check(improvement, evidence)) {
      const trial = evidence.heldOut.find(
        ({ description }) => description === evidence.recommendation,
      );
      if (!trial) {
        throw new Error('No held-out results for the recommendation');
      }
      descriptions.set(evidence.skill, trial.description);
      for (const item of trial.results) {
        observe(item);
      }
      for (const entry of [...evidence.training, ...evidence.heldOut]) {
        for (const item of entry.results) {
          sessions.push(...item.attempts.map(({ outcome }) => outcome));
        }
      }
      sessions.push(...evidence.proposals.map(({ outcome }) => outcome));
    } else {
      throw new Error('Invalid saved case evidence');
    }
  }
  return { data, cases, observations, descriptions, sessions };
}

export function usage(sessions: Array<Session>) {
  const ms = sessions.reduce((sum, item) => sum + item.durationMs, 0);
  const tokens = sessions.reduce(
    (sum, item) => sum + (item.tokens?.total ?? 0),
    0,
  );
  const cost = sessions.reduce((sum, item) => sum + (item.cost ?? 0), 0);
  const priced = cost > 0 && sessions.every((item) => item.cost !== undefined);
  const counted = sessions.length && sessions.every((item) => item.tokens);
  return `${sessions.length} sessions, ${ms} ms, ${counted ? tokens : 'n/a'} tokens, estimated cost ${priced ? `$${cost.toFixed(5)}` : 'n/a'}`;
}

export function compareReports(before: unknown, after: unknown) {
  const a = analyze(before);
  const b = analyze(after);
  if (a.data.command !== b.data.command) {
    throw new Error('Cannot compare different evaluation modes');
  }
  const left = a.data.settings;
  const right = b.data.settings;
  if (left.component !== right.component) {
    throw new Error('Cannot compare different skill components');
  }
  const baseline = left.fixtureHash;
  const candidate = right.fixtureHash;
  if (baseline && candidate && baseline !== candidate) {
    throw new Error(
      'Fixture fingerprints differ; repeat both runs with the same suite and runner version',
    );
  }
  if (
    !a.cases.size ||
    a.cases.size !== b.cases.size ||
    [...a.cases.keys()].some((key) => !b.cases.has(key))
  ) {
    throw new Error(
      'No comparable case set: check prompts, labels, rubrics and missing cases',
    );
  }
  const lines = [
    `${a.data.command === 'improve' ? 'Recommended descriptions on held-out cases' : 'Paired cases'} (baseline → candidate)`,
    ...[a, b].map(
      ({ data, sessions }) =>
        `${clean(data.model)} (${clean(data.status)}): ${usage(sessions)}`,
    ),
    `Fixtures: ${baseline === candidate && baseline?.startsWith('v2:') ? clean(baseline) : 'legacy run: full fixture contents unverified'}`,
  ];
  if (a.data.model !== b.data.model) {
    lines.push('Warning: models differ');
  }
  for (const key of ['repetitions', 'iterations', 'seed', 'limits'] as const) {
    if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) {
      lines.push(
        `Warning: ${key} differs (${clean(JSON.stringify(left[key]) ?? 'n/a')} → ${clean(JSON.stringify(right[key]) ?? 'n/a')})`,
      );
    }
  }
  if (a.data.status !== 'complete' || b.data.status !== 'complete') {
    lines.push('Warning: partial run; only mutually scored observations count');
  }
  for (const skill of new Set([
    ...a.descriptions.keys(),
    ...b.descriptions.keys(),
  ])) {
    const from = a.descriptions.get(skill);
    const to = b.descriptions.get(skill);
    if (from !== to) {
      lines.push(
        `${clean(skill)}: ${clean(from ?? '(missing)')} → ${clean(to ?? '(missing)')}`,
      );
    }
  }
  const beforeSkills = left.skillHashes;
  const afterSkills = right.skillHashes;
  if (beforeSkills && afterSkills) {
    const names = new Set([
      ...Object.keys(beforeSkills),
      ...Object.keys(afterSkills),
    ]);
    const changed = [...names]
      .filter((skill) => beforeSkills[skill] !== afterSkills[skill])
      .map(clean);
    if (changed.length) {
      lines.push(
        `Skill instructions or metadata changed: ${changed.join(', ')}`,
      );
    }
  } else {
    lines.push(
      'Warning: skill file fingerprints unavailable for one or both runs',
    );
  }
  const changes: Array<string> = [];
  let regressions = 0;
  let gains = 0;
  const groups = new Map<
    string,
    { before: number; after: number; n: number; excluded: number }
  >();
  for (const [key, { group, label, pass }] of a.cases) {
    const next = b.cases.get(key)?.pass ?? null;
    const row = groups.get(group) ?? { before: 0, after: 0, n: 0, excluded: 0 };
    groups.set(group, row);
    if (pass === null || next === null) {
      row.excluded++;
      changes.push(`Inconclusive: ${label}`);
      continue;
    }
    row.n++;
    row.before += Number(pass);
    row.after += Number(next);
    if (next !== pass) {
      if (next) {
        gains++;
      } else {
        regressions++;
      }
      changes.push(`${next ? 'New pass' : 'Regression'}: ${label}`);
    }
  }
  for (const [group, row] of groups) {
    const delta = row.n
      ? `${(((row.after - row.before) * 100) / row.n).toFixed(1)} pp`
      : 'n/a';
    lines.push(
      `${group}: ${row.before}/${row.n} → ${row.after}/${row.n} (${delta}); ${row.excluded} inconclusive`,
    );
  }
  lines.push(
    `Regressions: ${regressions}; new passes: ${gains}; inconclusive: ${changes.length - gains - regressions}`,
  );
  return [...lines, ...changes].join('\n');
}

export function selectionMatrices(data: unknown) {
  const { observations, descriptions, data: report } = analyze(data);
  if (!observations.length) {
    return '';
  }
  const groups = Map.groupBy(observations, (item) => item.skill);
  const names = new Set([...groups.keys(), ...descriptions.keys()]);
  const rows: Array<{
    label: string;
    total: number;
    none: number;
    reads: Map<string, number>;
  }> = [];
  const lines = ['Query confusion: target | TP FP FN TN inconclusive'];
  if (report.command === 'improve') {
    lines.unshift('Recommended description, held-out cases only');
  }
  for (const [skill, items] of groups) {
    const score = triggerScores(items);
    lines.push(
      `${skill} | ${score.truePositives} ${score.falseTriggers} ${score.missedTriggers} ${score.trueNegatives} ${score.inconclusive}`,
    );
    for (const expected of [true, false]) {
      const row = {
        label: `${skill} ${expected ? '+' : '-'}`,
        total: 0,
        none: 0,
        reads: new Map<string, number>(),
      };
      for (const item of items) {
        if (item.case.should_trigger !== expected) {
          continue;
        }
        for (const { outcome, selected } of item.attempts) {
          if (outcome.status !== 'ok') {
            continue;
          }
          row.total++;
          if (!selected.length) {
            row.none++;
          }
          for (const selectedSkill of new Set(selected)) {
            names.add(selectedSkill);
            row.reads.set(
              selectedSkill,
              (row.reads.get(selectedSkill) ?? 0) + 1,
            );
          }
        }
      }
      rows.push(row);
    }
  }
  const columns = [...names].sort();
  lines.push(
    '',
    'Co-selection: completed attempts (+ expected, - not expected); multiple reads allowed',
    columns.map((skill, i) => `${i + 1}=${clean(skill)}`).join('  '),
  );
  const width = Math.max(...rows.map((row) => row.label.length));
  const values = (cells: Array<number>) =>
    cells.map((n) => String(n).padStart(4)).join(' ');
  lines.push(
    `${'Target'.padEnd(width)}  All None ${values(columns.map((_, i) => i + 1))}`,
  );
  for (const row of rows) {
    lines.push(
      `${row.label.padEnd(width)} ${values([row.total, row.none, ...columns.map((skill) => row.reads.get(skill) ?? 0)])}`,
    );
  }
  return lines.join('\n');
}
