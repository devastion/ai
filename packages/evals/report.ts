import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { isRecord, readJsonObject } from '@devastion/shared/json';

import { selectionMatrices, usage } from './analysis.ts';
import { resultsRoot } from './fixtures.ts';
import type { Improvement } from './improve.ts';
import type { QualityResult } from './quality.ts';
import { classify, triggerScores } from './triggers.ts';
import type { TriggerResult } from './triggers.ts';

export type ReportSection = {
  title: string;
  summary: Array<string>;
  evidence: QualityResult | TriggerResult | Improvement;
};

export type Report = {
  version: 1;
  command: 'run' | 'triggers' | 'improve';
  model: string;
  startedAt: string;
  status: 'cancelled' | 'incomplete' | 'complete';
  settings: object;
  summary: Array<string>;
  sections: Array<ReportSection>;
};

export function qualitySections(
  results: ReadonlyArray<QualityResult>,
  planned: number,
  component: 'instructions' | 'references' | 'skill' = 'skill',
) {
  const complete = results.filter(({ verdicts }) => verdicts);
  const withSkill = complete.filter(
    ({ verdicts }) => verdicts?.withSkill.pass,
  ).length;
  const withoutSkill = complete.filter(
    ({ verdicts }) => verdicts?.withoutSkill.pass,
  ).length;
  const summary = [
    `With ${component}: ${withSkill}/${complete.length} passed; without ${component}: ${withoutSkill}/${complete.length} passed`,
    `Incomplete started pairs: ${results.length - complete.length}; not started: ${planned - results.length}`,
  ];
  if (component !== 'skill' && complete.length) {
    for (const arm of ['withSkill', 'withoutSkill'] as const) {
      const outcomes = complete.map((item) => item[arm]);
      const label = arm === 'withSkill' ? 'With' : 'Without';
      summary.push(
        `${label} ${component} · scored solvers · ${usage(outcomes)} · ${outcomes.reduce((sum, value) => sum + value.reads.length, 0)} distinct file reads across sessions`,
      );
    }
    const changed = complete.filter(
      (item) =>
        item.verdicts?.withSkill.pass !== item.verdicts?.withoutSkill.pass,
    );
    for (const item of changed) {
      summary.push(
        `Case #${item.case.id} · passed only ${item.verdicts?.withSkill.pass ? 'with' : 'without'} ${component}`,
      );
    }
  }
  const sections = results.map((item) => ({
    title: `${item.skill} quality #${item.case.id}`,
    summary: [
      item.error ??
        `With ${component}: ${item.verdicts?.withSkill.pass ? 'pass' : 'fail'}; without ${component}: ${item.verdicts?.withoutSkill.pass ? 'pass' : 'fail'}`,
    ],
    evidence: item,
  }));
  return { summary, sections, incomplete: complete.length !== planned };
}

function percent(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

function scoreLine(results: ReadonlyArray<TriggerResult>): string {
  const score = triggerScores(results);
  return `Precision ${percent(score.precision)}, recall ${percent(score.recall)}, F1 ${percent(score.f1)}; ${score.truePositives} correct triggers, ${score.trueNegatives} correct non-triggers, ${score.missedTriggers} missed triggers, ${score.falseTriggers} false triggers, ${score.inconclusive} inconclusive (${score.incompleteAttempts} incomplete/unrun attempts)`;
}

export function triggerSections(
  results: ReadonlyArray<TriggerResult>,
  planned: number,
) {
  const sections = results.map((item) => {
    const { hits, misses, incomplete, pass } = classify(item);
    const verdict = pass ? 'Pass' : 'Fail';
    return {
      title: `${item.skill}: ${item.case.query}`,
      summary: [
        `${pass === null ? 'Inconclusive' : verdict}; ${hits} triggered, ${misses} did not trigger, ${incomplete} incomplete/unrun`,
      ],
      evidence: item,
    };
  });
  return {
    summary: [
      scoreLine(results),
      `Not started: ${planned - results.length} cases`,
    ],
    sections,
    incomplete:
      results.length !== planned ||
      results.some((item) => classify(item).pass === null),
  };
}

export function improvementSections(result: Improvement) {
  const { training, heldOut, regressions, proposals } = result;
  const summary = [
    result.reason,
    `Newly failing held-out cases: ${regressions.length}`,
    ...heldOut.map(
      (trial, index) =>
        `Held-out ${index === 0 ? 'original' : 'candidate'}: ${scoreLine(trial.results)}`,
    ),
  ];
  const sections = [
    {
      title: `${result.skill} description recommendation`,
      summary: [
        result.recommendation,
        ...training.map(
          (trial, index) => `Training #${index}: ${scoreLine(trial.results)}`,
        ),
      ],
      evidence: result,
    },
  ];
  const incomplete =
    proposals.some(
      ({ outcome, error }) => outcome.status !== 'ok' || error !== undefined,
    ) ||
    heldOut.length === 0 ||
    [...training, ...heldOut].some(({ results }) =>
      results.some((item) => classify(item).pass === null),
    );
  return { summary, sections, incomplete };
}

function escapeHtml(text: string): string {
  return text.replaceAll(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

const reportLimit = 64 * 1024 * 1024;
const runId = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

function resultsDirectory() {
  const root = resolve(resultsRoot);
  if (realpathSync(root) !== join(realpathSync(dirname(root)), 'results')) {
    throw new Error('Results directory must not be a symlink');
  }
  return root;
}

export function recentReports() {
  if (!lstatSync(resolve(resultsRoot), { throwIfNoEntry: false })) {
    return [];
  }
  const root = resultsDirectory();
  return readdirSync(root, { withFileTypes: true })
    .flatMap((entry) => {
      if (!entry.isDirectory() || !runId.test(entry.name)) {
        return [];
      }
      const file = lstatSync(join(root, entry.name, 'results.json'), {
        throwIfNoEntry: false,
      });
      return file?.isFile() ? [{ id: entry.name, date: file.mtime }] : [];
    })
    .toSorted((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 10);
}

function isSummary(value: unknown): value is Array<string> {
  return (
    Array.isArray(value) &&
    value.every((line: unknown) => typeof line === 'string')
  );
}

function isSection(
  value: unknown,
): value is Pick<ReportSection, 'title' | 'summary'> & { evidence: unknown } {
  return (
    isRecord(value) &&
    typeof value.title === 'string' &&
    isSummary(value.summary) &&
    'evidence' in value
  );
}

export function readReport(id: string) {
  if (!runId.test(id)) {
    throw new Error('Invalid run ID');
  }
  const dir = join(resultsDirectory(), id);
  if (realpathSync(dir) !== join(realpathSync(dirname(dir)), id)) {
    throw new Error('Run directory must not be a symlink');
  }
  const filePath = join(dir, 'results.json');
  const input = readJsonObject(filePath, reportLimit);
  if (input.state !== 'read') {
    throw new Error('Missing, invalid, or oversized results file');
  }
  const data = input.value;
  if (
    data.version !== 1 ||
    (data.command !== 'run' &&
      data.command !== 'triggers' &&
      data.command !== 'improve') ||
    typeof data.model !== 'string' ||
    typeof data.startedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.startedAt)) ||
    (data.status !== 'complete' &&
      data.status !== 'incomplete' &&
      data.status !== 'cancelled') ||
    !isRecord(data.settings) ||
    !isSummary(data.summary) ||
    !Array.isArray(data.sections) ||
    !data.sections.every(isSection)
  ) {
    throw new Error(`Unsupported results file: ${join(dir, 'results.json')}`);
  }
  return {
    dir,
    data: {
      ...data,
      command: data.command,
      model: data.model,
      startedAt: data.startedAt,
      status: data.status,
      settings: data.settings,
      sections: data.sections,
      summary: data.summary,
    },
  };
}

export function regenerateReport(id: string): string {
  const { dir, data } = readReport(id);
  const matrices = data.command === 'triggers' ? selectionMatrices(data) : '';
  const heading = `Skill evals: ${data.command} — ${data.model}`;
  const summaryHtml = data.summary
    .map((value) => `<li>${escapeHtml(value)}</li>`)
    .join('');
  const sections = data.sections
    .map(
      ({ title, summary, evidence }) =>
        `<details><summary>${escapeHtml(title)}<span>${escapeHtml(summary.join(' · '))}</span></summary><pre>${escapeHtml(JSON.stringify(evidence, null, 2))}</pre></details>`,
    )
    .join('\n');
  const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(heading)}</title>
<style>:root{color-scheme:light dark}body{font:1rem/1.5 system-ui;max-width:70rem;margin:2rem auto;padding:0 1rem;overflow-wrap:anywhere}details{margin:.75rem 0}summary{cursor:pointer;font-weight:600}summary span{display:block;margin-left:1rem;font-weight:400}pre{white-space:pre-wrap;padding:1rem;border:1px solid currentColor}</style>
<h1>${escapeHtml(heading)}</h1><p>Run: ${escapeHtml(id)} — ${escapeHtml(data.status)}</p><ul>${summaryHtml}</ul>
<details><summary>Run settings</summary><pre>${escapeHtml(JSON.stringify(data.settings, null, 2))}</pre></details>
${matrices ? `<h2>Selection matrices</h2><pre style="white-space:pre;overflow:auto">${escapeHtml(matrices)}</pre>` : ''}
<h2>Case evidence</h2>${sections}</html>\n`;
  const file = join(dir, 'report.html');
  const temp = join(dir, `${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, html, { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
  return file;
}

export function reportFiles(report: Report, limit = reportLimit) {
  const full = `${JSON.stringify(report, null, 2)}\n`;
  if (Buffer.byteLength(full) <= limit) {
    return { results: full, status: report.status };
  }
  const notice =
    'Large report: full evidence is in results.full.json. Model answers, file reads and grading explanations are omitted here.';
  const compact = `${JSON.stringify(
    { ...report, summary: [notice, ...report.summary] },
    (key, value: unknown) => {
      if (
        key === 'answer' ||
        (key === 'evidence' && typeof value === 'string')
      ) {
        return '[see results.full.json]';
      }
      if (key === 'reads' && Array.isArray(value)) {
        return [];
      }
      return value;
    },
  )}\n`;
  if (Buffer.byteLength(compact) <= limit) {
    return { results: compact, full, status: report.status };
  }
  const summaryOnly: Report = {
    ...report,
    model: report.model.slice(0, 512),
    status: report.status === 'cancelled' ? 'cancelled' : 'incomplete',
    settings: {},
    summary: [
      'Summary only: case metadata exceeds the analysis limit. See results.full.json.',
      ...report.summary.slice(0, 2).map((line) => line.slice(0, 1024)),
    ],
    sections: [],
  };
  const results = `${JSON.stringify(summaryOnly)}\n`;
  return { results, full, status: summaryOnly.status };
}

export function saveResults(report: Report) {
  mkdirSync(resultsRoot, { recursive: true, mode: 0o700 });
  const id = randomUUID();
  const dir = join(resultsDirectory(), id);
  mkdirSync(dir, { mode: 0o700 });
  const { results, full, status } = reportFiles(report);
  const options = { flag: 'wx', mode: 0o600 };
  if (full) {
    writeFileSync(join(dir, 'results.full.json'), full, options);
  }
  writeFileSync(join(dir, 'results.json'), results, options);
  return { path: id, status };
}

export function saveReport(report: Report) {
  const { path, status } = saveResults(report);
  return { path: regenerateReport(path), status };
}
