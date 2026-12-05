import { createHash } from 'node:crypto';

import type { CommitStrategy, CommitStyle } from './commit.ts';

export type ApprovalPlan = {
  repository: string;
  worktree: string;
  branch: string;
  baseOid: string;
  index: Uint8Array;
  indexTreeOid: string;
  strategy: CommitStrategy;
  style: CommitStyle;
  commits: ReadonlyArray<{ treeOid: string; patch: Uint8Array; message: Uint8Array }>;
};

export type ApprovalRequest =
  | {
      mode: 'tui';
      originalApproved: boolean;
      decision: 'approved' | 'cancelled' | 'unavailable' | 'not-requested';
    }
  | { mode: 'non-tui'; originalApproved: boolean };

export type CapturedPlan = { readonly digest: string };
export type ApprovalChallenge = {
  authorize: (request: ApprovalRequest) => PlanAuthorization | undefined;
};
export type PlanAuthorization = { consume: (fresh: ApprovalPlan) => boolean };

const LENGTH_BYTES = 8;
const SPACE = 0x20;
const DELETE = 127;

function validOid(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(value);
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function validBranchParts(value: string): boolean {
  if (['..', '@{', '//'].some((part) => value.includes(part))) {
    return false;
  }
  if (value.endsWith('/') || value.endsWith('.')) {
    return false;
  }
  return !value.split('/').some((part) => part.startsWith('.') || part.endsWith('.lock'));
}

function validBranch(value: unknown): value is string {
  if (typeof value !== 'string' || !value.isWellFormed() || !value.startsWith('refs/heads/')) {
    return false;
  }
  if (value.length === 'refs/heads/'.length || /[~^:?*\\[]/u.test(value)) {
    return false;
  }
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= SPACE || code === DELETE) {
      return false;
    }
  }
  return validBranchParts(value);
}

function validOptions(value: Record<string, unknown>): boolean {
  if (value['strategy'] !== 'atomic' && value['strategy'] !== 'mono') {
    return false;
  }
  if (value['style'] !== 'conventional' && value['style'] !== 'imperative') {
    return false;
  }
  if (!Array.isArray(value['commits']) || value['commits'].length === 0) {
    return false;
  }
  return value['strategy'] !== 'mono' || value['commits'].length === 1;
}

function validIdentity(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.isWellFormed() && !value.includes('\0')
  );
}

function validHeader(value: unknown): boolean {
  if (
    !object(value) ||
    !validIdentity(value['repository']) ||
    !validIdentity(value['worktree']) ||
    !validBranch(value['branch'])
  ) {
    return false;
  }
  if (!validOid(value['baseOid']) || !validOid(value['indexTreeOid'])) {
    return false;
  }
  return value['baseOid'].length === value['indexTreeOid'].length && validOptions(value);
}

function bytes(value: unknown): Uint8Array {
  if (
    !(value instanceof Uint8Array) ||
    value.byteLength === 0 ||
    value.buffer instanceof SharedArrayBuffer
  ) {
    throw new TypeError('Expected nonempty, non-shared bytes');
  }
  return Uint8Array.from(value);
}

export function capturePlan(plan: ApprovalPlan): CapturedPlan {
  if (!validHeader(plan)) {
    throw new TypeError('Invalid approval plan');
  }
  const fields: Uint8Array[] = [];
  function string(value: string): void {
    fields.push(Buffer.from(value, 'utf8'));
  }
  string('git-commit-approval-v2');
  string(plan.repository);
  string(plan.worktree);
  string(plan.branch);
  string(plan.baseOid);
  fields.push(bytes(plan.index));
  string(plan.indexTreeOid);
  string(plan.strategy);
  string(plan.style);
  string(String(plan.commits.length));
  for (const commit of plan.commits) {
    if (
      !object(commit) ||
      !validOid(commit.treeOid) ||
      commit.treeOid.length !== plan.baseOid.length
    ) {
      throw new TypeError('Invalid commit tree');
    }
    string(commit.treeOid);
    fields.push(bytes(commit.patch), bytes(commit.message));
  }
  if (plan.commits.at(-1)?.treeOid !== plan.indexTreeOid) {
    throw new TypeError('Final tree must match index tree');
  }
  const hash = createHash('sha256');
  for (const field of fields) {
    const length = Buffer.alloc(LENGTH_BYTES);
    length.writeBigUInt64BE(BigInt(field.byteLength));
    hash.update(length).update(field);
  }
  return Object.freeze({ digest: hash.digest('hex') });
}

function validRequest(request: unknown): boolean {
  if (!object(request) || typeof request['originalApproved'] !== 'boolean') {
    return false;
  }
  if (request['mode'] === 'non-tui') {
    return true;
  }
  if (request['mode'] !== 'tui') {
    return false;
  }
  return ['approved', 'cancelled', 'unavailable', 'not-requested'].some(
    (decision) => decision === request['decision'],
  );
}

export function prepareApproval(plan: ApprovalPlan): ApprovalChallenge {
  const captured = capturePlan(plan);
  let requested = false;
  return Object.freeze({
    authorize(request: ApprovalRequest): PlanAuthorization | undefined {
      if (requested) {
        return undefined;
      }
      requested = true;
      if (!validRequest(request)) {
        throw new TypeError('Invalid approval request');
      }
      if (
        request.mode === 'tui' &&
        request.decision !== 'approved' &&
        (request.decision !== 'not-requested' || !request.originalApproved)
      ) {
        return undefined;
      }
      let consumed = false;
      return Object.freeze({
        consume(fresh: ApprovalPlan): boolean {
          if (consumed) {
            return false;
          }
          consumed = true;
          try {
            return capturePlan(fresh).digest === captured.digest;
          } catch {
            return false;
          }
        },
      });
    },
  });
}
