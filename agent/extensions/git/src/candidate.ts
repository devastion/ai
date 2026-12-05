import { createHash } from 'node:crypto';

export type ExpectedCandidate = { tree: string; parent: string | null; message: Buffer };

const SHA1_LENGTH = 40;
const SHA256_LENGTH = 64;
const SPACE_CODE = 32;
const TAB_CODE = 9;
const MAX_TIMESTAMP = 9_223_372_036_854_775_807n;
const DELETE_CODE = 127;
const SEPARATOR = '\n\n';
const SINGLE_LINE_HEADERS = new Set(['tree', 'parent', 'author', 'committer', 'encoding']);

type Headers = { tree?: string; parents: string[]; seen: Set<string>; previous: string };

function oid(value: string, length: number): boolean {
  return value.length === length && /^[0-9a-f]+$/u.test(value);
}

function hasControl(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code !== undefined && ((code < SPACE_CODE && code !== TAB_CODE) || code === DELETE_CODE)) {
      return true;
    }
  }
  return false;
}

function validIdentity(value: string): boolean {
  const match = /^[^<>]* <[^<>]*> (?<date>0|[1-9][0-9]*) [+-][0-9]{4}$/u.exec(value);
  const date = match?.groups?.['date'];
  return date !== undefined && BigInt(date) <= MAX_TIMESTAMP;
}

function checkOrder(headers: Headers, key: string): void {
  const { previous } = headers;
  const allowed = new Map<string, string[]>([
    ['', ['tree']],
    ['tree', ['parent', 'author']],
    ['parent', ['author']],
    ['author', ['committer']],
  ]);
  const next = allowed.get(previous);
  if (
    next === undefined ? SINGLE_LINE_HEADERS.has(key) && key !== 'encoding' : !next.includes(key)
  ) {
    throw new Error('Invalid header order');
  }
}

// oxlint-disable-next-line complexity -- Validation rejects distinct malformed input cases.
function addHeader(headers: Headers, line: string): void {
  if (line.startsWith(' ')) {
    if (headers.previous === '' || SINGLE_LINE_HEADERS.has(headers.previous) || hasControl(line)) {
      throw new Error('Invalid header continuation');
    }
    return;
  }
  const match = /^(?<key>[a-z][a-z0-9-]*) (?<value>.+)$/u.exec(line);
  const key = match?.groups?.['key'];
  const value = match?.groups?.['value'];
  if (key === undefined || value === undefined || hasControl(value)) {
    throw new Error('Malformed header');
  }
  checkOrder(headers, key);
  if ((key === 'author' || key === 'committer') && !validIdentity(value)) {
    throw new Error('Invalid identity');
  }
  if (headers.seen.has(key) && key !== 'parent' && key !== 'mergetag') {
    throw new Error('Duplicate header');
  }
  headers.seen.add(key);
  headers.previous = key;
  if (key === 'tree') {
    headers.tree = value;
  }
  if (key === 'parent') {
    headers.parents.push(value);
  }
}

// oxlint-disable-next-line complexity -- Validation rejects distinct malformed input cases.
function parseCandidate(
  raw: Buffer,
  length: number,
): { tree: string; parents: string[]; message: Buffer } {
  if (!Buffer.isBuffer(raw) || raw.includes(0)) {
    throw new Error('Invalid candidate bytes');
  }
  const separator = raw.indexOf(SEPARATOR);
  if (separator === -1) {
    throw new Error('Missing header separator');
  }
  const headers: Headers = { parents: [], seen: new Set(), previous: '' };
  for (const line of raw.subarray(0, separator).toString('latin1').split('\n')) {
    addHeader(headers, line);
  }
  const { tree, parents, seen } = headers;
  if (
    tree === undefined ||
    !oid(tree, length) ||
    parents.some((parent) => !oid(parent, length)) ||
    parents.length > 1 ||
    !seen.has('author') ||
    !seen.has('committer')
  ) {
    throw new Error('Invalid mandatory headers');
  }
  return { tree, parents, message: raw.subarray(separator + SEPARATOR.length) };
}

function validateExpected(
  item: ExpectedCandidate | undefined,
  length: number,
): asserts item is ExpectedCandidate {
  if (
    item === undefined ||
    typeof item.tree !== 'string' ||
    !oid(item.tree, length) ||
    (item.parent !== null && (typeof item.parent !== 'string' || !oid(item.parent, length))) ||
    !Buffer.isBuffer(item.message)
  ) {
    throw new Error('Invalid expected candidate');
  }
}

function verifyCandidate(raw: Buffer, item: ExpectedCandidate, length: number): string {
  const parsed = parseCandidate(raw, length);
  if (
    parsed.tree !== item.tree ||
    (parsed.parents[0] ?? null) !== item.parent ||
    !parsed.message.equals(item.message)
  ) {
    throw new Error('Candidate mismatch');
  }
  return createHash(length === SHA1_LENGTH ? 'sha1' : 'sha256')
    .update(`commit ${raw.length}\0`)
    .update(raw)
    .digest('hex');
}

// oxlint-disable-next-line complexity -- Validation rejects distinct malformed input cases.
export function verifyCandidates(candidates: Buffer[], expected: ExpectedCandidate[]): string[] {
  if (
    !Array.isArray(candidates) ||
    !Array.isArray(expected) ||
    expected.length === 0 ||
    candidates.length !== expected.length
  ) {
    throw new Error('Invalid candidate list');
  }
  const length = expected[0]?.tree.length;
  if (length !== SHA1_LENGTH && length !== SHA256_LENGTH) {
    throw new Error('Invalid expected tree OID');
  }
  const result: string[] = [];
  for (let index = 0; index < expected.length; index += 1) {
    const item = expected[index];
    const raw = candidates[index];
    validateExpected(item, length);
    if (raw === undefined) {
      throw new Error('Invalid expected candidate');
    }
    if (index > 0 && item.parent !== result[index - 1]) {
      throw new Error('Expected chain mismatch');
    }
    result.push(verifyCandidate(raw, item, length));
  }
  return result;
}
