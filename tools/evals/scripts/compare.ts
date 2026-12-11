#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { EVAL_DIR, isErrored, readResults } from '../src/history.ts';
import type { EvalResult } from '../src/run.ts';

interface Outcome {
  passed: number;
  runs: number;
  cost: number;
  tokens: number;
  failing: Set<string>;
}

function runDir(arg: string): string {
  const dir =
    isAbsolute(arg) || arg.includes('/') ? resolve(arg) : join(EVAL_DIR, arg);
  if (!existsSync(dir)) {
    console.error(`compare: no results at ${dir}`);
    process.exit(1);
  }
  return dir;
}

function keyOf(result: EvalResult): string {
  return result.variant === undefined
    ? result.case
    : `${result.case} (${result.variant})`;
}

function outcomes(results: ReadonlyArray<EvalResult>): Map<string, Outcome> {
  const out = new Map<string, Outcome>();
  for (const result of results) {
    const entry = out.get(keyOf(result)) ?? {
      passed: 0,
      runs: 0,
      cost: 0,
      tokens: 0,
      failing: new Set<string>(),
    };
    entry.runs += 1;
    entry.passed += result.pass ? 1 : 0;
    entry.cost += result.usage.cost + result.judgeUsage.cost;
    entry.tokens += result.usage.totalTokens;
    for (const check of result.checks.filter((c) => !c.pass)) {
      entry.failing.add(`check: ${check.name}`);
    }
    for (const assertion of result.assertions.filter((a) => !a.passed)) {
      entry.failing.add(`assertion: ${assertion.text}`);
    }
    out.set(keyOf(result), entry);
  }
  return out;
}

const rate = (o: Outcome): number => o.passed / o.runs;
const ratio = (o: Outcome): string => `${o.passed}/${o.runs}`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;
const money = (value: number): string => `$${value.toFixed(2)}`;

function totals(
  map: ReadonlyMap<string, Outcome>,
  keys: ReadonlyArray<string>,
) {
  const picked = keys.flatMap((key) => map.get(key) ?? []);
  const sum = (pick: (o: Outcome) => number): number =>
    picked.reduce((total, o) => total + pick(o), 0);
  return {
    passRate: picked.length === 0 ? 0 : sum(rate) / picked.length,
    cost: sum((o) => o.cost / o.runs),
    tokens: sum((o) => o.tokens / o.runs),
  };
}

const [first, second] = process.argv.slice(2);
if (first === undefined || second === undefined) {
  console.error(
    'usage: compare.ts <run id or results dir> <run id or results dir>',
  );
  process.exit(2);
}
const beforeResults = readResults(runDir(first));
const afterResults = readResults(runDir(second));
const erroredBefore = beforeResults.filter(isErrored).length;
const erroredAfter = afterResults.filter(isErrored).length;
const before = outcomes(beforeResults.filter((r) => !isErrored(r)));
const after = outcomes(afterResults.filter((r) => !isErrored(r)));
const shared = [...before.keys()].filter((key) => after.has(key)).toSorted();
const onlyBefore = [...before.keys()]
  .filter((key) => !after.has(key))
  .toSorted();
const onlyAfter = [...after.keys()]
  .filter((key) => !before.has(key))
  .toSorted();
const a = totals(before, shared);
const b = totals(after, shared);

const lines = [
  `compare ${first} -> ${second}: ${shared.length} cases in both, ${onlyBefore.length} only in ${first}, ${onlyAfter.length} only in ${second}`,
  `errored runs left out (no model output or a provider error): ${erroredBefore} -> ${erroredAfter}`,
  `cases in both: pass rate ${percent(a.passRate)} -> ${percent(b.passRate)}, cost per run ${money(a.cost)} -> ${money(b.cost)}, tokens per run ${Math.round(a.tokens)} -> ${Math.round(b.tokens)}`,
];
const changed = shared.filter((key) => {
  const x = before.get(key);
  const y = after.get(key);
  return x !== undefined && y !== undefined && rate(x) !== rate(y);
});
if (changed.length > 0) {
  lines.push('changed:');
}
for (const key of changed) {
  const x = before.get(key);
  const y = after.get(key);
  if (x === undefined || y === undefined) {
    continue;
  }
  lines.push(
    `  ${rate(y) > rate(x) ? 'better' : 'worse '} ${key}: ${ratio(x)} -> ${ratio(y)}`,
  );
  if (rate(y) < rate(x)) {
    lines.push(
      ...[...y.failing].flatMap((f) =>
        x.failing.has(f) ? [] : [`      now failing ${f}`],
      ),
    );
  }
}
for (const [label, keys] of [
  [`only in ${first}`, onlyBefore],
  [`only in ${second}`, onlyAfter],
] as const) {
  if (keys.length > 0) {
    lines.push(`${label}: ${keys.join(', ')}`);
  }
}
process.stdout.write(`${lines.join('\n')}\n`);
