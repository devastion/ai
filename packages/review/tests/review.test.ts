import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import reviewExtension from '../src/index.ts';

const dialogs = vi.hoisted(() => ({
  select: vi.fn(),
  confirm: vi.fn(),
  input: vi.fn(),
}));

vi.mock('@devastion/ui/dialogs', () => ({
  createDialogs: () => dialogs,
}));

vi.mock('@devastion/config/extension', () => ({
  defineExtensionConfig: () => ({ get: () => ({ enabled: true }) }),
}));

interface Reply {
  code?: number;
  stdout?: string;
  stderr?: string;
}

type Respond = Reply | (() => Reply);
type Replies = Record<string, Respond>;

interface Repo {
  branch: string;
  status: string;
}

interface SessionEntry {
  id: string;
  type: 'message' | 'custom';
  customType?: string;
  data?: unknown;
}

interface StartOptions {
  repo?: Partial<Repo>;
  replies?: Replies;
  entries?: Array<SessionEntry>;
  idle?: boolean;
  skill?: boolean;
  triage?: boolean;
}

interface FakeContext {
  cwd: string;
  hasUI: boolean;
  ui: {
    notify: ReturnType<typeof vi.fn>;
    setWidget: ReturnType<typeof vi.fn>;
    setEditorText: ReturnType<typeof vi.fn>;
    theme: { fg(color: string, text: string): string };
  };
  isIdle(): boolean;
  waitForIdle: ReturnType<typeof vi.fn>;
  navigateTree: ReturnType<typeof vi.fn>;
  sessionManager: {
    getLeafId(): string | null;
    getEntries(): Array<SessionEntry>;
    getBranch(): Array<SessionEntry>;
  };
}

type Handler = (args: string, ctx: FakeContext) => Promise<void>;

interface FakePi {
  registerCommand(name: string, command: { handler: Handler }): void;
  on(): void;
  exec: ReturnType<typeof execOf>;
  getCommands(): Array<{ name: string }>;
  appendEntry: ReturnType<typeof vi.fn>;
  sendUserMessage: ReturnType<typeof vi.fn>;
}

function asApi(fake: FakePi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

function message(id: string): SessionEntry {
  return { id, type: 'message' };
}

function repoReplies(repo: Repo) {
  return {
    'git rev-parse --is-inside-work-tree': { stdout: 'true\n' },
    'git status --porcelain': () => ({ stdout: repo.status }),
    'git status --porcelain --untracked-files=no': () => ({
      stdout: repo.status,
    }),
    'git symbolic-ref --short -q HEAD': () => ({ stdout: `${repo.branch}\n` }),
    'git symbolic-ref --short refs/remotes/origin/HEAD': {
      stdout: 'origin/main\n',
    },
    'git for-each-ref --format=%(refname:short) refs/heads': {
      stdout: 'main\nfeature\nfix\n',
    },
    'git log -n20 --format=%H %s': { stdout: 'abc1234aaaa Fix the parser\n' },
    'git rev-parse --verify --quiet main': { stdout: 'base0\n' },
    'git merge-base HEAD main': { stdout: 'def456\n' },
    'gh pr view 12 --json title,baseRefName,headRefName': {
      stdout: JSON.stringify({
        title: 'Add retries',
        baseRefName: 'main',
        headRefName: 'feat/retry',
      }),
    },
    'gh pr checkout 12': () => {
      repo.branch = 'feat/retry';
      return {};
    },
    'git switch feature': () => {
      repo.branch = 'feature';
      return {};
    },
  };
}

function execOf(replies: Replies) {
  return vi.fn(async (command: string, args: Array<string>) => {
    const key = [command, ...args].join(' ');
    const respond = replies[key];
    const reply: Reply =
      typeof respond === 'function'
        ? respond()
        : (respond ?? { code: 1, stderr: `unscripted: ${key}` });
    return {
      stdout: reply.stdout ?? '',
      stderr: reply.stderr ?? '',
      code: reply.code ?? 0,
      killed: false,
      truncated: false,
    };
  });
}

function start(options: StartOptions = {}) {
  const repo: Repo = { branch: 'feature', status: '', ...options.repo };
  const exec = execOf({ ...repoReplies(repo), ...options.replies });
  const entries: Array<SessionEntry> = options.entries ?? [];
  let leaf: string | null = entries.at(-1)?.id ?? null;
  const navigateTree = vi.fn(async (target: string) => {
    leaf = target;
    return { cancelled: false };
  });
  const appendEntry = vi.fn((customType: string, data?: unknown) => {
    const id = `e${entries.length + 1}`;
    entries.push({ id, type: 'custom', customType, data });
    leaf = id;
  });
  const sendUserMessage = vi.fn();
  const ctx: FakeContext = {
    cwd: '/repo',
    hasUI: true,
    ui: {
      notify: vi.fn(),
      setWidget: vi.fn(),
      setEditorText: vi.fn(),
      theme: { fg: (_color, text) => text },
    },
    isIdle: () => options.idle ?? true,
    waitForIdle: vi.fn(async () => undefined),
    navigateTree,
    sessionManager: {
      getLeafId: () => leaf,
      getEntries: () => entries,
      getBranch: () => entries,
    },
  };
  const commands = new Map<string, Handler>();
  const getCommands = () => [
    ...(options.skill === false ? [] : [{ name: 'skill:review' }]),
    ...(options.triage === true ? [{ name: 'skill:review-triage' }] : []),
  ];
  reviewExtension(
    asApi({
      registerCommand: (name: string, command: { handler: Handler }) => {
        commands.set(name, command.handler);
      },
      on: () => undefined,
      exec,
      getCommands,
      appendEntry,
      sendUserMessage,
    }),
  );
  return {
    repo,
    exec,
    ctx,
    commands,
    navigateTree,
    appendEntry,
    sendUserMessage,
  };
}

type Harness = ReturnType<typeof start>;

async function runReview(harness: Harness, args: string): Promise<void> {
  await harness.commands.get('review')?.(args, harness.ctx);
}

async function runEnd(harness: Harness): Promise<void> {
  await harness.commands.get('end-review')?.('', harness.ctx);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('/review', () => {
  it('starts an uncommitted review on a fresh branch', async () => {
    const harness = start({
      repo: { status: ' M a.txt' },
      entries: [message('e1'), message('e2')],
    });
    await runReview(harness, 'uncommitted');
    expect(harness.navigateTree).toHaveBeenCalledWith('e1', {
      summarize: false,
      label: 'review',
    });
    expect(harness.ctx.ui.setEditorText).toHaveBeenCalledWith('');
    expect(harness.appendEntry).toHaveBeenCalledWith('review-session', {
      originId: 'e2',
      originBranch: 'feature',
    });
    expect(harness.sendUserMessage).toHaveBeenCalledWith(
      '/skill:review Review the uncommitted changes (staged, unstaged and untracked) against HEAD: git diff HEAD, plus git status for untracked files.',
      { expandPromptTemplates: true },
    );
    expect(harness.navigateTree.mock.invocationCallOrder[0]).toBeLessThan(
      harness.sendUserMessage.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('runs in place in an empty session', async () => {
    const harness = start({ repo: { status: ' M a.txt' } });
    await runReview(harness, 'uncommitted');
    expect(harness.navigateTree).not.toHaveBeenCalled();
    expect(harness.appendEntry).toHaveBeenCalledWith('review-session', {
      originId: null,
      originBranch: 'feature',
    });
    expect(harness.sendUserMessage).toHaveBeenCalledTimes(1);
  });

  it('appends the extra instruction', async () => {
    const harness = start({ repo: { status: ' M a.txt' } });
    await runReview(harness, 'uncommitted --extra "focus on error handling"');
    expect(harness.sendUserMessage).toHaveBeenCalledWith(
      '/skill:review Review the uncommitted changes (staged, unstaged and untracked) against HEAD: git diff HEAD, plus git status for untracked files.\n\nfocus on error handling',
      { expandPromptTemplates: true },
    );
  });

  it('preselects uncommitted on a dirty tree', async () => {
    dialogs.select.mockResolvedValueOnce(undefined);
    const harness = start({ repo: { status: ' M a.txt' } });
    await runReview(harness, '');
    expect(dialogs.select).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        options: [
          expect.objectContaining({ value: 'uncommitted' }),
          expect.anything(),
          expect.anything(),
          expect.anything(),
        ],
      }),
    );
  });

  it('refuses a pull request on a dirty tree before checkout', async () => {
    const harness = start({ repo: { status: ' M a.txt' } });
    await runReview(harness, 'pr 12');
    expect(harness.exec).not.toHaveBeenCalledWith(
      'gh',
      ['pr', 'checkout', '12'],
      expect.anything(),
    );
    expect(harness.ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringMatching(/tracked/),
      'warning',
    );
    expect(dialogs.confirm).not.toHaveBeenCalled();
  });

  it('refuses when busy, outside a repo, during a review, and without the review skill', async () => {
    const busy = start({ idle: false });
    await runReview(busy, 'uncommitted');
    expect(busy.ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringMatching(/finish/),
      'warning',
    );

    const outside = start({
      replies: {
        'git rev-parse --is-inside-work-tree': {
          code: 128,
          stderr: 'not a git repository',
        },
      },
    });
    await runReview(outside, 'uncommitted');
    expect(outside.ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringMatching(/git repository/),
      'warning',
    );

    const active = start({
      entries: [
        message('e1'),
        {
          id: 'e2',
          type: 'custom',
          customType: 'review-session',
          data: { originId: 'e1', originBranch: 'feature' },
        },
      ],
    });
    await runReview(active, 'uncommitted');
    expect(active.ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringMatching(/already active/),
      'warning',
    );

    const noSkill = start({ skill: false });
    await runReview(noSkill, 'uncommitted');
    expect(noSkill.ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringMatching(/skill/),
      'warning',
    );

    for (const harness of [busy, outside, active, noSkill]) {
      expect(harness.sendUserMessage).not.toHaveBeenCalled();
      expect(harness.navigateTree).not.toHaveBeenCalled();
    }
  });

  it('names gh and its stderr when gh fails', async () => {
    const harness = start({
      replies: {
        'gh pr view 12 --json title,baseRefName,headRefName': {
          code: 1,
          stderr: 'gh: not logged in\n',
        },
      },
    });
    await runReview(harness, 'pr 12');
    expect(harness.ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringMatching(/^gh .*not logged in/),
      'error',
    );
    expect(harness.exec).not.toHaveBeenCalledWith(
      'gh',
      ['pr', 'checkout', '12'],
      expect.anything(),
    );
  });
});

describe('/end-review', () => {
  it('returns without a summary', async () => {
    const harness = start({ entries: [message('e1'), message('e2')] });
    await runReview(harness, 'uncommitted');
    dialogs.select.mockResolvedValueOnce({ value: 'return' });
    await runEnd(harness);
    expect(harness.navigateTree).toHaveBeenLastCalledWith('e2', {
      summarize: false,
    });
    expect(harness.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(dialogs.confirm).not.toHaveBeenCalled();
  });

  it('fixes the findings with a summary and the fix prompt', async () => {
    const harness = start({ entries: [message('e1'), message('e2')] });
    await runReview(harness, 'uncommitted');
    dialogs.select.mockResolvedValueOnce({ value: 'fix' });
    await runEnd(harness);
    expect(harness.navigateTree).toHaveBeenLastCalledWith('e2', {
      summarize: true,
      customInstructions: expect.stringContaining('Verdict'),
      replaceInstructions: true,
    });
    expect(harness.sendUserMessage).toHaveBeenLastCalledWith(
      expect.stringContaining('blocking'),
    );
    expect(harness.navigateTree.mock.invocationCallOrder[1]).toBeLessThan(
      harness.sendUserMessage.mock.invocationCallOrder[1] ?? 0,
    );
  });

  it('hands the findings to review-triage when that skill is loaded', async () => {
    const harness = start({
      entries: [message('e1'), message('e2')],
      triage: true,
    });
    await runReview(harness, 'uncommitted');
    dialogs.select.mockResolvedValueOnce({ value: 'fix' });
    await runEnd(harness);
    expect(harness.sendUserMessage).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\/skill:review-triage /),
    );
  });

  it('offers to switch back after a pull request review', async () => {
    const harness = start({ entries: [message('e1'), message('e2')] });
    dialogs.confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    await runReview(harness, 'pr 12');
    expect(harness.repo.branch).toBe('feat/retry');
    dialogs.select.mockResolvedValueOnce({ value: 'return' });
    await runEnd(harness);
    expect(harness.exec).toHaveBeenCalledWith(
      'git',
      ['switch', 'feature'],
      expect.anything(),
    );
    expect(harness.repo.branch).toBe('feature');
  });

  it('only notifies without a review session', async () => {
    const harness = start({ entries: [message('e1')] });
    await runEnd(harness);
    expect(harness.ctx.ui.notify).toHaveBeenCalledWith(
      'No review session to end.',
      'info',
    );
    expect(dialogs.select).not.toHaveBeenCalled();
    expect(harness.navigateTree).not.toHaveBeenCalled();
  });
});
