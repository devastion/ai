import type { CommitStyle } from './commit.ts';

export type CommitGroup = { ids: string[]; message: string };
export type CommitPlan = CommitGroup[];
export type PlanErrorCode =
  | 'invalid-snapshot'
  | 'duplicate-snapshot-id'
  | 'invalid-style'
  | 'invalid-plan'
  | 'invalid-group'
  | 'unknown-id'
  | 'duplicate-id'
  | 'missing-id'
  | 'invalid-message';
export type PlanValidation =
  | { ok: true; plan: CommitPlan }
  | { ok: false; error: { code: PlanErrorCode; group?: number; detail: string } };
type PlanFailure = Extract<PlanValidation, { ok: false }>;

const conventional =
  /^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([^()\s]+\))?(?<breaking>!)?: \S.*$/u;
const typePrefix = /^[A-Za-z]+(?:\([^)]*\))?!?:/u;
const breakingFooter = /^BREAKING[ -]CHANGE: \S/mu;
const lineLimit = 72;

function styleProblem(subject: string, message: string, style: CommitStyle): string | undefined {
  if (style === 'imperative') {
    return typePrefix.test(subject) || !/^\p{Lu}/u.test(subject)
      ? 'Subject does not match imperative style'
      : undefined;
  }
  const match = conventional.exec(subject);
  if (!match) {
    return 'Subject does not match conventional style';
  }
  if (Boolean(match.groups?.['breaking']) !== breakingFooter.test(message)) {
    return 'Breaking marker and footer must appear together';
  }
  return undefined;
}

function messageProblem(message: string, style: CommitStyle): string | undefined {
  if (!message.isWellFormed()) {
    return 'Message contains ill-formed Unicode';
  }
  if (
    ['\0', '\r', '\v', '\f', '\u001C', '\u001D', '\u001E', '\u0085', '\u2028', '\u2029'].some(
      (character) => message.includes(character),
    )
  ) {
    return 'Message contains an invalid newline or NUL';
  }
  const lines = message.split('\n');
  const subject = lines[0] ?? '';
  if (!subject.trim()) {
    return 'Subject is empty';
  }
  // oxlint-disable-next-line typescript/no-misused-spread -- Count Unicode code points deliberately.
  if (lines.some((line) => [...line].length > lineLimit)) {
    return 'A line exceeds 72 Unicode characters';
  }
  if (lines.length > 1 && lines[1] !== '') {
    return 'Body must follow a blank line';
  }
  if (subject.trimEnd().endsWith('.')) {
    return 'Subject ends with a period';
  }
  return styleProblem(subject, message, style);
}

function failure(code: PlanErrorCode, detail: string, group?: number): PlanFailure {
  return group === undefined
    ? { ok: false, error: { code, detail } }
    : { ok: false, error: { code, group, detail } };
}

function snapshotIds(snapshot: unknown): Set<string> | PlanFailure {
  if (!Array.isArray(snapshot)) {
    return failure('invalid-snapshot', 'Snapshot must be an array of nonempty IDs');
  }
  const expected = new Set<string>();
  for (const id of snapshot) {
    if (typeof id !== 'string' || id.length === 0) {
      return failure('invalid-snapshot', 'Snapshot must contain only nonempty IDs');
    }
    if (expected.has(id)) {
      return failure('duplicate-snapshot-id', 'Snapshot IDs must be unique');
    }
    expected.add(id);
  }
  return expected;
}

function groupShape(value: unknown): value is { ids: unknown[]; message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'ids' in value &&
    Array.isArray(value.ids) &&
    value.ids.length > 0 &&
    'message' in value &&
    typeof value.message === 'string'
  );
}

function validateGroup(
  value: unknown,
  index: number,
  coverage: { expected: Set<string>; seen: Set<string> },
  style: CommitStyle,
): CommitGroup | PlanFailure {
  if (!groupShape(value)) {
    return failure('invalid-group', 'Group needs nonempty IDs and a message', index);
  }
  const ids: string[] = [];
  for (const id of value.ids) {
    if (typeof id !== 'string' || !coverage.expected.has(id)) {
      return failure('unknown-id', 'Group contains an unknown ID', index);
    }
    if (coverage.seen.has(id)) {
      return failure('duplicate-id', 'ID appears more than once', index);
    }
    coverage.seen.add(id);
    ids.push(id);
  }
  const problem = messageProblem(value.message, style);
  if (problem !== undefined) {
    return failure('invalid-message', problem, index);
  }
  return { ids, message: value.message };
}

export function validateCommitPlan(
  snapshot: unknown,
  input: unknown,
  style: unknown,
): PlanValidation {
  const expected = snapshotIds(snapshot);
  if (!(expected instanceof Set)) {
    return expected;
  }
  if (style !== 'imperative' && style !== 'conventional') {
    return failure('invalid-style', 'Unknown message style');
  }
  if (!Array.isArray(input) || input.length === 0) {
    return failure('invalid-plan', 'Plan must contain at least one group');
  }
  const seen = new Set<string>();
  const plan: CommitPlan = [];
  for (const [index, value] of input.entries()) {
    const group = validateGroup(value, index, { expected, seen }, style);
    if ('ok' in group) {
      return group;
    }
    plan.push(group);
  }
  if (seen.size !== expected.size) {
    return failure('missing-id', 'Plan does not cover every snapshot ID');
  }
  return { ok: true, plan };
}
