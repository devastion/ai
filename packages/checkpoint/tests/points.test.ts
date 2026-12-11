import { describe, expect, it } from 'vite-plus/test';
import { checkpointsOf, forkLeaf, restorePoint } from '../src/points.ts';
import type { Entry } from '../src/points.ts';

function message(id: string, parentId: string | null): Entry {
  return { id, parentId, type: 'message' };
}

function checkpoint(
  id: string,
  parentId: string,
  entryId: string,
  commit: string,
): Entry {
  return {
    id,
    parentId,
    type: 'custom',
    customType: 'checkpoint',
    data: { entryId, commit },
  };
}

const tree: ReadonlyArray<Entry> = [
  message('root', null),
  message('u1', 'root'),
  checkpoint('c1', 'u1', 'u1', 'commit-u1'),
  message('a1', 'c1'),
  message('u2', 'a1'),
  checkpoint('c2', 'u2', 'a1', 'commit-a1'),
];

function lookup(
  entries: ReadonlyArray<Entry>,
): (id: string) => Entry | undefined {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return (id) => byId.get(id);
}

describe('checkpointsOf', () => {
  it('ignores malformed checkpoint data', () => {
    const checkpoints = checkpointsOf([
      checkpoint('ok', 'u1', 'u1', 'commit-ok'),
      {
        id: 'bad-type',
        parentId: null,
        type: 'custom',
        customType: 'checkpoint',
        data: { entryId: 1, commit: 'x' },
      },
      {
        id: 'bad-data',
        parentId: null,
        type: 'custom',
        customType: 'checkpoint',
        data: null,
      },
      {
        id: 'other',
        parentId: null,
        type: 'custom',
        customType: 'todo-state',
        data: { entryId: 'u2', commit: 'y' },
      },
      {
        id: 'wrong-kind',
        parentId: null,
        type: 'message',
        customType: 'checkpoint',
        data: { entryId: 'u3', commit: 'z' },
      },
    ]);
    expect([...checkpoints]).toEqual([['u1', 'commit-ok']]);
  });
});

describe('restorePoint', () => {
  it('returns the checkpoint of the leaf itself', () => {
    const checkpoints = checkpointsOf(tree);
    expect(restorePoint(lookup(tree), 'u1', checkpoints)).toBe('commit-u1');
  });

  it('falls back to the nearest ancestor with a checkpoint', () => {
    const checkpoints = checkpointsOf(tree);
    expect(restorePoint(lookup(tree), 'u2', checkpoints)).toBe('commit-a1');
  });

  it('is undefined without a checkpoint on the path or without a leaf', () => {
    const checkpoints = checkpointsOf(tree);
    expect(restorePoint(lookup(tree), 'root', checkpoints)).toBeUndefined();
    expect(restorePoint(lookup(tree), null, checkpoints)).toBeUndefined();
  });
});

describe('forkLeaf', () => {
  it('is the parent before the entry and the entry itself at it', () => {
    const getEntry = lookup(tree);
    expect(forkLeaf(getEntry, 'u2', 'before')).toBe('a1');
    expect(forkLeaf(getEntry, 'u2', 'at')).toBe('u2');
  });

  it('is null before a root entry', () => {
    expect(forkLeaf(lookup(tree), 'root', 'before')).toBeNull();
  });
});
