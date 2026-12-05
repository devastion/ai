import type { CommitPlan } from './plan.ts';
import { parseStagedRaw } from './staged.ts';
import type { StagedRecord } from './staged.ts';

export type PrivateIndexGit = (args: string[], stdin: Buffer) => Promise<Buffer>;

function pathKey(path: Buffer): string {
  return path.toString('hex');
}

// oxlint-disable-next-line eslint/complexity -- Validate independent raw record invariants.
function checkedRecords(records: StagedRecord[]): void {
  const ids = new Set<string>();
  const occupied = new Set<string>();
  for (const record of records) {
    if (typeof record.id !== 'string' || !record.id || ids.has(record.id)) {
      throw new Error('Invalid or duplicate record ID');
    }
    ids.add(record.id);
    const paths = [record.sourcePath, record.destinationPath];
    if (
      paths.some(
        (path) =>
          path !== null && (!Buffer.isBuffer(path) || path.length === 0 || path.includes(0)),
      )
    ) {
      throw new Error('Invalid path');
    }
    for (const key of new Set(
      paths.filter((path): path is Buffer => path !== null).map((path) => pathKey(path)),
    )) {
      if (occupied.has(key)) {
        throw new Error('Overlapping record paths');
      }
      occupied.add(key);
    }
    const first = record.sourcePath ?? record.destinationPath;
    if (!first) {
      throw new Error('Missing path');
    }
    const two = record.status === 'R' || record.status === 'C';
    const raw = Buffer.concat([
      Buffer.from(
        `:${record.oldMode} ${record.newMode} ${record.oldOid} ${record.newOid} ${record.status}${record.score ?? ''}\0`,
      ),
      first,
      Buffer.from([0]),
      ...(two && record.destinationPath ? [record.destinationPath, Buffer.from([0])] : []),
    ]);
    parseStagedRaw(raw);
    if (
      (record.status === 'A') !== (record.sourcePath === null) ||
      (record.status === 'D') !== (record.destinationPath === null) ||
      (two && (!record.sourcePath || !record.destinationPath)) ||
      (!two &&
        record.sourcePath &&
        record.destinationPath &&
        !record.sourcePath.equals(record.destinationPath))
    ) {
      throw new Error('Invalid record paths');
    }
  }
}

type Delta = { oldMode: string; oldOid: string; newMode: string; newOid: string };
function expectedDelta(records: StagedRecord[]): Map<string, Delta> {
  const changes = new Map<string, Delta>();
  function put(path: Buffer, side: 'old' | 'new', mode: string, oid: string): void {
    const key = pathKey(path);
    const zero = '0'.repeat(oid.length);
    const value = changes.get(key) ?? {
      oldMode: '000000',
      oldOid: zero,
      newMode: '000000',
      newOid: zero,
    };
    if ((side === 'old' ? value.oldMode : value.newMode) !== '000000') {
      throw new Error('Overlapping record paths');
    }
    if (side === 'old') {
      value.oldMode = mode;
      value.oldOid = oid;
    } else {
      value.newMode = mode;
      value.newOid = oid;
    }
    changes.set(key, value);
  }
  for (const record of records) {
    if (record.sourcePath && record.status !== 'C') {
      put(record.sourcePath, 'old', record.oldMode, record.oldOid);
    }
    if (record.destinationPath) {
      put(record.destinationPath, 'new', record.newMode, record.newOid);
    }
  }
  return changes;
}

async function diffDelta(
  run: PrivateIndexGit,
  base: string,
  tree: string,
): Promise<Map<string, Delta>> {
  const raw = await run(
    [
      '--no-replace-objects',
      'diff-tree',
      '-r',
      '--raw',
      '-z',
      '--no-abbrev',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=none',
      base,
      tree,
    ],
    Buffer.alloc(0),
  );
  return expectedDelta(parseStagedRaw(raw));
}

function equalDelta(actual: Map<string, Delta>, expected: Map<string, Delta>): boolean {
  return (
    actual.size === expected.size &&
    [...expected].every(([key, value]) => JSON.stringify(actual.get(key)) === JSON.stringify(value))
  );
}

function indexInput(records: StagedRecord[], oidLength: number): Buffer {
  const parts: Buffer[] = [];
  for (const record of records) {
    if (record.sourcePath && record.status !== 'C') {
      parts.push(Buffer.from(`0 ${'0'.repeat(oidLength)}\t`), record.sourcePath, Buffer.from([0]));
    }
  }
  for (const record of records) {
    if (record.destinationPath) {
      parts.push(
        Buffer.from(`${record.newMode} ${record.newOid}\t`),
        record.destinationPath,
        Buffer.from([0]),
      );
    }
  }
  return Buffer.concat(parts);
}

// oxlint-disable-next-line eslint/complexity, eslint/max-params -- Keep the runner and tree inputs explicit.
export async function buildGroupTrees(
  run: PrivateIndexGit,
  plan: CommitPlan,
  records: StagedRecord[],
  baseTree: string,
  stagedTree: string,
): Promise<string[]> {
  if (
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(baseTree) ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(stagedTree) ||
    baseTree.length !== stagedTree.length
  ) {
    throw new Error('Invalid tree OID');
  }
  checkedRecords(records);
  const snapshot = records.map((record) => ({
    ...record,
    sourcePath: record.sourcePath && Buffer.from(record.sourcePath),
    destinationPath: record.destinationPath && Buffer.from(record.destinationPath),
  }));
  if (!Array.isArray(plan) || plan.length === 0) {
    throw new Error('Invalid plan');
  }
  const byId = new Map(snapshot.map((record) => [record.id, record]));
  const seen = new Set<string>();
  const groups = plan.map((group) => {
    if (!Array.isArray(group.ids) || group.ids.length === 0 || typeof group.message !== 'string') {
      throw new Error('Invalid group');
    }
    return group.ids.map((id) => {
      const record = byId.get(id);
      if (!record || seen.has(id)) {
        throw new Error('Unknown or duplicate ID');
      }
      seen.add(id);
      return record;
    });
  });
  if (seen.size !== snapshot.length) {
    throw new Error('Incomplete plan');
  }
  const combined = expectedDelta(snapshot);
  if (!equalDelta(await diffDelta(run, baseTree, stagedTree), combined)) {
    throw new Error('Staged tree delta mismatch');
  }
  await run(['--no-replace-objects', 'read-tree', baseTree], Buffer.alloc(0));
  let previous = baseTree;
  const trees: string[] = [];
  for (const group of groups) {
    const expected = expectedDelta(group);
    await run(
      ['--no-replace-objects', 'update-index', '-z', '--index-info'],
      indexInput(group, baseTree.length),
    );
    const output = await run(['--no-replace-objects', 'write-tree'], Buffer.alloc(0));
    const tree = output.toString('ascii').trim();
    if (!new RegExp(`^[0-9a-f]{${baseTree.length}}$`, 'u').test(tree)) {
      throw new Error('Invalid write-tree output');
    }
    const actual = await diffDelta(run, previous, tree);
    if (!equalDelta(actual, expected)) {
      throw new Error('Group tree delta mismatch or path conflict');
    }
    trees.push(tree);
    previous = tree;
  }
  if (previous !== stagedTree) {
    throw new Error('Final tree mismatch');
  }
  return trees;
}
