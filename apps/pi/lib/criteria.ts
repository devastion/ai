import { asRecord } from '@devastion/shared/json';

import type { Kind } from './feature-store.ts';

interface Criterion {
  n: number;
  text: string;
}

interface Marker {
  n: number;
  result: 'PASS' | 'FAIL';
  evidence: string;
}

export interface AcEntry extends Marker {
  rev: string;
  at: number;
}

const maxEvidence = 500;
const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/u;
const acLine = /^\s*[-*]\s+(?:\[[ xX]\]\s+)?AC-(\d+):\s*(\S.*)$/u;
const rHeading = /^#{1,6}\s+R(\d+)\b[\s.:)-]*(.*)$/u;
const requirement = /^###\s+Requirement:\s*(.+)$/u;
const marker = /\[AC:(\d+):(PASS|FAIL)\]\s+(\S.*)$/u;
const checkLine = /^\s*[-*]\s+AC-(\d+):\s*`([^`\n]+)`\s*$/u;

export interface Check {
  n: number;
  command: string;
}

// `## Checks` lines bind a criterion to the command pi runs to prove it:
// "- AC-1: `pnpm test`". Code owns the result of a checked criterion.
export function checks(text: string): Array<Check> {
  return (section(text, /^checks$/iu) ?? []).flatMap((line) => {
    const match = checkLine.exec(line);
    const command = match?.[2]?.trim();
    return match && command ? [{ n: Number(match[1]), command }] : [];
  });
}

function section(text: string, title: RegExp): Array<string> | undefined {
  const lines = text.split(/\r?\n/u);
  const start = lines.findIndex((line) =>
    title.test(heading.exec(line)?.[2] ?? ''),
  );
  if (start === -1) {
    return undefined;
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => heading.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

function acceptanceCriteria(text: string): Array<Criterion> {
  return (section(text, /^acceptance\s+criteria$/iu) ?? []).flatMap((line) => {
    const match = acLine.exec(line);
    return match
      ? [{ n: Number(match[1]), text: (match[2] ?? '').trim() }]
      : [];
  });
}

function numberedRequirements(text: string): Array<Criterion> {
  return text.split(/\r?\n/u).flatMap((line) => {
    const match = rHeading.exec(line.replaceAll('*', ''));
    return match
      ? [{ n: Number(match[1]), text: (match[2] ?? '').trim() }]
      : [];
  });
}

// REMOVED requirements cannot be checked, so only ADDED and MODIFIED count.
function openSpecRequirements(text: string): Array<Criterion> {
  const found: Array<Criterion> = [];
  let counted = false;
  for (const line of text.split(/\r?\n/u)) {
    const group = /^##\s+(.*?)\s*$/u.exec(line);
    if (group) {
      counted = /^(?:added|modified)\s+requirements$/iu.test(group[1] ?? '');
      continue;
    }
    const match = requirement.exec(line);
    if (counted && match) {
      found.push({ n: found.length + 1, text: (match[1] ?? '').trim() });
    }
  }
  return found;
}

export function criteria(kind: Kind, source: string, openspec: boolean) {
  const found =
    kind === 'issue'
      ? acceptanceCriteria(source)
      : openspec
        ? openSpecRequirements(source)
        : numberedRequirements(source);
  const seen = new Set<number>();
  return found.filter((item) => {
    const fresh = item.n >= 1 && !seen.has(item.n);
    seen.add(item.n);
    return fresh;
  });
}

export function issueProblems(text: string): Array<string> {
  const problems: Array<string> = [];
  const numbers = acceptanceCriteria(text).map((item) => item.n);
  if (!numbers.length) {
    problems.push(
      'Add acceptance criteria as "- [ ] AC-n: <condition>" lines.',
    );
  }
  const duplicate = numbers.find((n, index) => numbers.indexOf(n) !== index);
  if (duplicate !== undefined) {
    problems.push(`AC-${duplicate} appears more than once.`);
  }
  const sorted = [...new Set(numbers)].toSorted((a, b) => a - b);
  if (sorted.some((n, index) => n !== index + 1)) {
    problems.push('Number acceptance criteria AC-1 to AC-k without gaps.');
  }
  if (!section(text, /^verification\s+plan$/iu)?.some((line) => line.trim())) {
    problems.push('Add a non-empty "## Verification plan" section.');
  }
  const known = new Set(numbers);
  const checked = checks(text);
  const unknown = checked.find((check) => !known.has(check.n));
  if (unknown) {
    problems.push(`Check for AC-${unknown.n} names no acceptance criterion.`);
  }
  const covered = new Set(checked.map((check) => check.n));
  const unchecked = [...known].find((n) => !covered.has(n));
  if (unchecked !== undefined) {
    problems.push(`Add a "## Checks" line for AC-${unchecked}.`);
  }
  return problems;
}

export function parseMarkers(text: string): Array<Marker> {
  return text.split(/\r?\n/u).flatMap((line) => {
    const match = marker.exec(line);
    const result = match?.[2];
    if (!match || (result !== 'PASS' && result !== 'FAIL')) {
      return [];
    }
    return [
      {
        n: Number(match[1]),
        result,
        evidence: (match[3] ?? '').trim().slice(0, maxEvidence),
      },
    ];
  });
}

export function mergeResults(
  previous: ReadonlyArray<AcEntry>,
  markers: ReadonlyArray<Marker>,
  list: ReadonlyArray<Criterion>,
  rev: string,
  at: number,
): Array<AcEntry> {
  const allowed = new Set(list.map((item) => item.n));
  const byNumber = new Map<number, AcEntry>();
  for (const entry of previous) {
    if (allowed.has(entry.n)) {
      byNumber.set(entry.n, entry);
    }
  }
  for (const item of markers) {
    if (allowed.has(item.n)) {
      byNumber.set(item.n, { ...item, rev, at });
    }
  }
  return [...byNumber.values()].toSorted((a, b) => a.n - b.n);
}

export function parseResults(body: string): Array<AcEntry> {
  let value: unknown;
  try {
    value = JSON.parse(body || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item: unknown) => {
    const row = asRecord(item);
    const result = row?.result;
    if (
      !row ||
      typeof row.n !== 'number' ||
      (result !== 'PASS' && result !== 'FAIL') ||
      typeof row.evidence !== 'string' ||
      typeof row.rev !== 'string' ||
      typeof row.at !== 'number'
    ) {
      return [];
    }
    return [
      { n: row.n, result, evidence: row.evidence, rev: row.rev, at: row.at },
    ];
  });
}

export function passed(
  results: ReadonlyArray<AcEntry>,
  n: number,
  rev?: string,
): boolean {
  const entry = results.find((item) => item.n === n);
  return (
    entry?.result === 'PASS' &&
    entry.evidence.trim() !== '' &&
    (rev === undefined || entry.rev === rev)
  );
}

export function evidenceGate(
  results: ReadonlyArray<AcEntry>,
  list: ReadonlyArray<Criterion>,
  rev?: string,
): boolean {
  return list.length > 0 && list.every((item) => passed(results, item.n, rev));
}

export function acBlock(
  list: ReadonlyArray<Criterion>,
  results: ReadonlyArray<AcEntry>,
): string {
  return `[ACCEPTANCE CRITERIA]
After running a criterion's check with bash in this turn, emit \`[AC:n:PASS] <command> → <result>\` or \`[AC:n:FAIL] <command> → <result>\` on its own line. Never emit a result for a check you did not run in this turn.

${list.map((item) => `AC-${item.n} [${results.find((entry) => entry.n === item.n)?.result ?? 'no result'}] ${item.text}`).join('\n')}`;
}

export function resultsBlock(
  list: ReadonlyArray<Criterion>,
  results: ReadonlyArray<AcEntry>,
): string {
  return list
    .map((item) => {
      const entry = results.find((result) => result.n === item.n);
      return entry
        ? `AC-${item.n} ${entry.result}: ${entry.evidence}`
        : `AC-${item.n} no result`;
    })
    .join('\n');
}
