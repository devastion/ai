import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import {
  currentTree,
  differingFiles,
  prune,
  restore,
  snapshot,
  treeOf,
  workTree,
} from '../src/git.ts';
import checkpoint from '../src/index.ts';
import type { Entry } from '../src/points.ts';

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock('@devastion/ui/dialogs', () => ({
  createDialogs: () => ({ confirm }),
}));

vi.mock('../src/git.ts', () => ({
  workTree: vi.fn(),
  snapshot: vi.fn(),
  treeOf: vi.fn(),
  currentTree: vi.fn(),
  differingFiles: vi.fn(),
  restore: vi.fn(),
  prune: vi.fn(),
}));

vi.mock('@devastion/config/extension', async () => {
  const { Value } = await import('typebox/value');
  return {
    defineExtensionConfig: (
      _pi: unknown,
      options: { schema: Parameters<typeof Value.Default>[0] },
    ) => ({ get: () => Value.Default(options.schema, {}) }),
  };
});

const ROOT = '/repo';

interface EventPayload {
  entryId?: string;
  position?: 'before' | 'at';
  newLeafId?: string | null;
  aborted?: boolean;
}

type Handler = (event: EventPayload, ctx: FakeCtx) => Promise<void> | void;

interface FakeCtx {
  hasUI: boolean;
  cwd: string;
  sessionManager: {
    getLeafId(): string | null;
    getEntries(): Array<Entry>;
    getBranch(): Array<Entry>;
    getEntry(id: string): Entry | undefined;
  };
  ui: { notify(message: string, type: string): void };
}

interface FakeApi {
  on(event: string, handler: Handler): () => void;
  appendEntry(customType: string, data: unknown): void;
}

function asApi(fake: FakeApi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

const branch: Array<Entry> = [
  { id: 'a0', parentId: null, type: 'message' },
  {
    id: 'ck',
    parentId: 'a0',
    type: 'custom',
    customType: 'checkpoint',
    data: { entryId: 'a0', commit: 'commit-a0' },
  },
  { id: 'u1', parentId: 'a0', type: 'message' },
];

async function open(
  options: {
    hasUI?: boolean;
    leaf?: string | null;
    entries?: Array<Entry>;
  } = {},
) {
  const handlers = new Map<string, Handler>();
  const appended: Array<{ customType: string; data: unknown }> = [];
  const notify = vi.fn();
  const entries = options.entries ?? [];
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  let leaf = options.leaf ?? null;
  const ctx: FakeCtx = {
    hasUI: options.hasUI ?? true,
    cwd: ROOT,
    sessionManager: {
      getLeafId: () => leaf,
      getEntries: () => entries,
      getBranch: () => entries,
      getEntry: (id) => byId.get(id),
    },
    ui: { notify },
  };
  checkpoint(
    asApi({
      on(event, handler) {
        handlers.set(event, handler);
        return () => handlers.delete(event);
      },
      appendEntry(customType, data) {
        appended.push({ customType, data });
      },
    }),
  );
  return {
    appended,
    notify,
    setLeaf(id: string | null) {
      leaf = id;
    },
    async emit(event: string, payload: EventPayload = {}) {
      await handlers.get(event)?.(payload, ctx);
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(workTree).mockResolvedValue(ROOT);
  vi.mocked(prune).mockResolvedValue(0);
  vi.mocked(treeOf).mockResolvedValue('tree-a0');
  vi.mocked(currentTree).mockResolvedValue('tree-now');
  vi.mocked(differingFiles).mockResolvedValue(['a.txt', 'new.txt']);
  vi.mocked(restore).mockResolvedValue('abcdef0123');
  confirm.mockResolvedValue(true);
});

describe('checkpoint extension', () => {
  it('snapshots at turn start and on settle, keyed by the leaf', async () => {
    vi.mocked(snapshot)
      .mockResolvedValueOnce('commit-1')
      .mockResolvedValueOnce('commit-2');
    const session = await open({ leaf: 'u1' });
    await session.emit('session_start');

    await session.emit('turn_start');
    session.setLeaf('a1');
    await session.emit('agent_settled', { aborted: false });

    expect(snapshot).toHaveBeenNthCalledWith(
      1,
      ROOT,
      expect.stringMatching(/\/checkpoints$/),
      undefined,
    );
    expect(snapshot).toHaveBeenNthCalledWith(
      2,
      ROOT,
      expect.stringMatching(/\/checkpoints$/),
      'commit-1',
    );
    expect(session.appended).toEqual([
      {
        customType: 'checkpoint',
        data: { entryId: 'u1', commit: 'commit-1' },
      },
      {
        customType: 'checkpoint',
        data: { entryId: 'a1', commit: 'commit-2' },
      },
    ]);
  });

  it('asks before restoring on fork and restores on yes', async () => {
    const session = await open({ entries: branch });
    await session.emit('session_start');

    await session.emit('session_before_fork', {
      entryId: 'u1',
      position: 'before',
    });

    expect(treeOf).toHaveBeenCalledWith(ROOT, 'commit-a0');
    expect(confirm).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ title: 'Restore files to this point?' }),
    );
    expect(restore).toHaveBeenCalledWith(
      ROOT,
      'commit-a0',
      expect.stringMatching(/\/checkpoints$/),
    );
    expect(session.notify).toHaveBeenCalledWith(
      expect.stringContaining('abcdef0'),
      'info',
    );
  });

  it('does not ask when the trees match', async () => {
    vi.mocked(currentTree).mockResolvedValue('tree-a0');
    const session = await open({ entries: branch });
    await session.emit('session_start');

    await session.emit('session_before_fork', {
      entryId: 'u1',
      position: 'before',
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
  });

  it('does not ask without a restore point', async () => {
    const session = await open({
      entries: [{ id: 'u1', parentId: null, type: 'message' }],
    });
    await session.emit('session_start');

    await session.emit('session_before_fork', {
      entryId: 'u1',
      position: 'before',
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(treeOf).not.toHaveBeenCalled();
  });

  it('restores after tree navigation', async () => {
    const session = await open({ entries: branch });
    await session.emit('session_start');

    await session.emit('session_tree', { newLeafId: 'a0' });

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenCalledWith(
      ROOT,
      'commit-a0',
      expect.stringMatching(/\/checkpoints$/),
    );
  });

  it('does nothing without a UI or outside a repo', async () => {
    const noUi = await open({ hasUI: false });
    await noUi.emit('session_start');
    await noUi.emit('turn_start');
    expect(workTree).not.toHaveBeenCalled();
    expect(snapshot).not.toHaveBeenCalled();

    vi.mocked(workTree).mockResolvedValue(undefined);
    const outside = await open({ leaf: 'u1' });
    await outside.emit('session_start');
    await outside.emit('turn_start');
    expect(prune).not.toHaveBeenCalled();
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('prunes at session start with retentionDays', async () => {
    const session = await open();
    await session.emit('session_start');

    expect(prune).toHaveBeenCalledWith(
      ROOT,
      expect.stringMatching(/\/checkpoints$/),
      14,
      expect.any(Number),
    );
  });
});
