import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { runCommand } from '../exec.ts';
import { isObject, list, num, parseJson } from '../json.ts';
import type { Json } from '../json.ts';
import type { ReportFormat } from './runners.ts';

export interface LineCoverage {
  covered: Set<number>;
  uncovered: Set<number>;
}

export type CoverageMap = Map<string, LineCoverage>;

export interface FileCoverage {
  file: string;
  changed: number;
  uncovered: Array<number>;
  loaded: boolean;
}

const GIT_TIMEOUT_MS = 10_000;
const PYTHON_TEST_FILE = /(?:^|\/)(?:test_[^/]*|[^/]*_test|conftest)\.py$/;

function canonical(cwd: string, path: string): string {
  const absolute = isAbsolute(path) ? path : resolve(cwd, path);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

function escapeGlob(path: string): string {
  return path.replaceAll(/[\\*?[\]{}()!+@]/g, String.raw`\$&`);
}

export function coverageArgs(
  report: ReportFormat,
  dir: string,
  cwd: string,
  files: ReadonlyArray<string>,
): Array<string> {
  if (report === 'junit-xml') {
    return ['--cov', `--cov-report=json:${join(dir, 'coverage.json')}`];
  }
  return [
    '--coverage.enabled=true',
    '--coverage.reporter=json',
    `--coverage.reportsDirectory=${dir}`,
    ...files.map(
      (file) => `--coverage.include=${escapeGlob(relative(cwd, file))}`,
    ),
  ];
}

export function coverageFile(report: ReportFormat, dir: string): string {
  return join(
    dir,
    report === 'junit-xml' ? 'coverage.json' : 'coverage-final.json',
  );
}

function lineCoverage(): LineCoverage {
  return { covered: new Set(), uncovered: new Set() };
}

export function parseIstanbul(
  text: string,
  cwd: string,
): CoverageMap | undefined {
  const root = parseJson(text);
  if (!isObject(root)) {
    return undefined;
  }
  const out: CoverageMap = new Map();
  for (const [path, entry] of Object.entries(root)) {
    if (
      !isObject(entry) ||
      !isObject(entry.statementMap) ||
      !isObject(entry.s)
    ) {
      continue;
    }
    const lines = lineCoverage();
    const counts = entry.s;
    for (const [id, location] of Object.entries(entry.statementMap)) {
      const start =
        isObject(location) && isObject(location.start)
          ? location.start.line
          : undefined;
      if (typeof start !== 'number') {
        continue;
      }
      if (num(counts[id]) > 0) {
        lines.covered.add(start);
      } else {
        lines.uncovered.add(start);
      }
    }
    for (const line of lines.covered) {
      lines.uncovered.delete(line);
    }
    out.set(canonical(cwd, path), lines);
  }
  return out;
}

function numbers(value: Json | undefined): Array<number> {
  return list(value).filter((item) => typeof item === 'number');
}

export function parseCoveragePy(
  text: string,
  cwd: string,
): CoverageMap | undefined {
  const root = parseJson(text);
  if (!isObject(root) || !isObject(root.files)) {
    return undefined;
  }
  const out: CoverageMap = new Map();
  for (const [path, entry] of Object.entries(root.files)) {
    if (!isObject(entry)) {
      continue;
    }
    out.set(canonical(cwd, path), {
      covered: new Set(numbers(entry.executed_lines)),
      uncovered: new Set(numbers(entry.missing_lines)),
    });
  }
  return out;
}

export function parseHunks(diff: string): Array<number> {
  const lines: Array<number> = [];
  for (const match of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    for (let line = start; line < start + count; line += 1) {
      lines.push(line);
    }
  }
  return lines;
}

async function changedLines(
  cwd: string,
  file: string,
): Promise<Array<number> | 'all'> {
  const tracked = await runCommand(
    ['git', 'ls-files', '--error-unmatch', '--', file],
    cwd,
    GIT_TIMEOUT_MS,
    undefined,
  );
  if (tracked.status !== 'exit' || tracked.exitCode !== 0) {
    return 'all';
  }
  const diff = await runCommand(
    ['git', 'diff', '--no-color', '--no-ext-diff', '-U0', 'HEAD', '--', file],
    cwd,
    GIT_TIMEOUT_MS,
    undefined,
  );
  return diff.status === 'exit' && diff.exitCode === 0
    ? parseHunks(diff.stdout)
    : 'all';
}

export async function changedCoverage(
  report: ReportFormat,
  cwd: string,
  files: ReadonlyArray<string>,
  coverage: CoverageMap,
): Promise<Array<FileCoverage>> {
  const out: Array<FileCoverage> = [];
  const python = report === 'junit-xml';
  for (const file of files) {
    if (python && PYTHON_TEST_FILE.test(file)) {
      continue;
    }
    const lines = coverage.get(canonical(cwd, file));
    if (lines === undefined && !python) {
      continue;
    }
    const changed = await changedLines(cwd, file);
    if (lines === undefined) {
      if (changed === 'all' || changed.length > 0) {
        out.push({
          file,
          changed: changed === 'all' ? 0 : changed.length,
          uncovered: [],
          loaded: false,
        });
      }
      continue;
    }
    const executable = new Set([...lines.covered, ...lines.uncovered]);
    const scope =
      changed === 'all'
        ? [...executable]
        : changed.filter((line) => executable.has(line));
    if (scope.length === 0) {
      continue;
    }
    out.push({
      file,
      changed: scope.length,
      uncovered: scope
        .filter((line) => lines.uncovered.has(line))
        .toSorted((a, b) => a - b),
      loaded: lines.covered.size > 0,
    });
  }
  return out;
}

function ranges(lines: ReadonlyArray<number>): string {
  const spans: Array<[number, number]> = [];
  for (const line of lines) {
    const last = spans.at(-1);
    if (last && line === last[1] + 1) {
      last[1] = line;
    } else {
      spans.push([line, line]);
    }
  }
  return spans
    .map(([from, to]) => (from === to ? `L${from}` : `L${from}-${to}`))
    .join(', ');
}

export function formatCoverage(
  cwd: string,
  files: ReadonlyArray<FileCoverage>,
  maxItems: number,
): string {
  if (files.length === 0) {
    return 'coverage: no changed lines in the changed files';
  }
  const loaded = files.filter((file) => file.loaded);
  const changed = loaded.reduce((sum, file) => sum + file.changed, 0);
  const uncovered = loaded.reduce(
    (sum, file) => sum + file.uncovered.length,
    0,
  );
  const unloaded = files.length - loaded.length;
  const lines = [
    `coverage of changed lines: ${uncovered} of ${changed} changed executable lines in ${loaded.length} file${loaded.length === 1 ? '' : 's'} not run by these tests${unloaded === 0 ? '' : `; ${unloaded} changed file${unloaded === 1 ? '' : 's'} not loaded at all`}`,
  ];
  for (const file of files.slice(0, maxItems)) {
    const shown = relative(cwd, file.file) || file.file;
    if (!file.loaded) {
      lines.push(`${shown}: not loaded by these tests`);
    } else if (file.uncovered.length > 0) {
      lines.push(
        `${shown}: ${file.uncovered.length} of ${file.changed} uncovered: ${ranges(file.uncovered)}`,
      );
    } else {
      lines.push(`${shown}: all ${file.changed} covered`);
    }
  }
  if (files.length > maxItems) {
    lines.push(`[truncated: ${files.length - maxItems} more files]`);
  }
  return lines.join('\n');
}

export async function readCoverage(
  report: ReportFormat,
  dir: string,
  cwd: string,
): Promise<CoverageMap | undefined> {
  const text = await readFile(coverageFile(report, dir), 'utf8').catch(
    () => '',
  );
  if (text === '') {
    return undefined;
  }
  return report === 'junit-xml'
    ? parseCoveragePy(text, cwd)
    : parseIstanbul(text, cwd);
}
