/* oxlint-disable typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions, quality/no-unsafe-dictionary-type -- a deliberately partial fake of Pi's API and tool context */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { registerGit } from '../src/git/index.ts';
import { GIT_REPO_CHANGED, GIT_STATUS } from '../src/git/events.ts';
import type { GitOptions } from '../src/config.ts';

interface Tool {
  name: string;
  execute: (
    id: string,
    params: Record<string, unknown>,
    signal: undefined,
    update: undefined,
    ctx: Ctx,
  ) => Promise<{ content: Array<{ text: string }> }>;
}

interface Ctx {
  cwd: string;
  hasUI: boolean;
  signal: undefined;
  tools: Array<{ name: string }>;
  executeTool: () => Promise<never>;
  sessionManager: { getSessionFile: () => undefined };
}

const dialog = vi.hoisted(() => ({ answer: false }));

vi.mock('@devastion/ui/dialogs', () => ({
  createDialogs: () => ({
    confirm: () => Promise.resolve(dialog.answer),
  }),
}));

const TEMP = process.env.TMPDIR ?? '/tmp';
let root = '';
let tools = new Map<string, Tool>();
const events: Array<[string, unknown]> = [];

function git(cwd: string, ...args: Array<string>): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'rerere.enabled=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
}

function options(overrides: Partial<GitOptions> = {}): GitOptions {
  return {
    enabled: true,
    maxOutputBytes: 20_000,
    maxLines: 400,
    commit: { confirm: 'always' },
    rebase: { backupRefs: true },
    finish: { checks: '' },
    worktree: { enabled: true, dir: '.worktrees', branchPrefix: '', setup: '' },
    ...overrides,
  };
}

function fakePi(): ExtensionAPI {
  const api = {
    on: () => undefined,
    registerTool: (tool: Tool) => {
      tools.set(tool.name, tool);
    },
    events: {
      emit: (name: string, data: unknown) => {
        events.push([name, data]);
      },
      on: () => () => undefined,
    },
  };
  return api as unknown as ExtensionAPI;
}

function ctx(cwd: string, hasUI = false): Ctx {
  return {
    cwd,
    hasUI,
    signal: undefined,
    tools: [],
    executeTool: () => Promise.reject(new Error('no bash in tests')),
    sessionManager: { getSessionFile: () => undefined },
  };
}

async function call(
  name: string,
  params: Record<string, unknown>,
  cwd = root,
  hasUI = false,
): Promise<string> {
  const tool = tools.get(name);
  if (tool === undefined) {
    throw new Error(`no tool ${name}`);
  }
  const result = await tool.execute(
    'id',
    params,
    undefined,
    undefined,
    ctx(cwd, hasUI),
  );
  return result.content.map((part) => part.text).join('\n');
}

function setup(opts: Partial<GitOptions> = {}): void {
  tools = new Map();
  events.length = 0;
  registerGit(fakePi(), () => options(opts));
}

beforeEach(() => {
  dialog.answer = false;
  root = realpathSync(mkdtempSync(join(TEMP, 'git-tools-')));
  git(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, '.gitignore'), '/.worktrees/\n');
  writeFileSync(join(root, 'a.txt'), 'one\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'init');
  setup();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('registration', () => {
  it('offers the eleven git tools and no separate worktree tool', () => {
    expect([...tools.keys()].sort()).toEqual([
      'git_blame',
      'git_branch',
      'git_commit',
      'git_diff',
      'git_log',
      'git_merge',
      'git_rebase',
      'git_show',
      'git_stage',
      'git_status',
      'git_worktree',
    ]);
  });

  it('leaves git_worktree out when its option is off', () => {
    setup({
      worktree: {
        enabled: false,
        dir: '.worktrees',
        branchPrefix: '',
        setup: '',
      },
    });
    expect(tools.has('git_worktree')).toBe(false);
    expect(tools.has('git_stage')).toBe(true);
  });
});

describe('git_stage', () => {
  it('stages a path and reports the staged count with a next step', async () => {
    writeFileSync(join(root, 'a.txt'), 'two\n');
    const text = await call('git_stage', { action: 'stage', paths: ['a.txt'] });
    expect(text).toContain('staged: 1 file(s)');
    expect(text).toContain('next: git_commit');
  });

  it('refuses a stage with no paths', async () => {
    expect(await call('git_stage', { action: 'stage' })).toBe(
      'git: refused: stage needs paths',
    );
  });

  it('applies a patch to the index only', async () => {
    writeFileSync(join(root, 'a.txt'), 'two\n');
    const patch = git(root, 'diff');
    git(root, 'checkout', '--', 'a.txt');
    writeFileSync(join(root, 'a.txt'), 'two\n');
    expect(await call('git_stage', { action: 'patch', patch })).toContain(
      'patch done',
    );
    expect(git(root, 'diff', '--cached', '--name-only').trim()).toBe('a.txt');
  });
});

describe('git_commit', () => {
  it('refuses when nothing is staged', async () => {
    expect(await call('git_commit', { message: 'x' })).toBe(
      'git: refused: nothing is staged; git_stage the files first',
    );
  });

  it('refuses without a user to confirm by default', async () => {
    writeFileSync(join(root, 'a.txt'), 'two\n');
    git(root, 'add', 'a.txt');
    expect(await call('git_commit', { message: 'Change a' })).toContain(
      'needs the user to confirm',
    );
    expect(git(root, 'log', '--format=%s').trim()).toBe('init');
  });

  it('commits without asking when confirm is never', async () => {
    setup({ commit: { confirm: 'never' } });
    writeFileSync(join(root, 'a.txt'), 'two\n');
    git(root, 'add', 'a.txt');
    const text = await call('git_commit', {
      message: 'Change a\n\nBecause tests',
    });
    expect(text).toContain('committed 1 file(s): Change a');
    expect(git(root, 'log', '-1', '--format=%B').trim()).toBe(
      'Change a\n\nBecause tests',
    );
  });

  it('refuses an empty message', async () => {
    setup({ commit: { confirm: 'never' } });
    writeFileSync(join(root, 'a.txt'), 'two\n');
    git(root, 'add', 'a.txt');
    expect(await call('git_commit', { message: '  ' })).toContain(
      'the commit message is empty',
    );
  });

  it('refuses during a merge in progress', async () => {
    setup({ commit: { confirm: 'never' } });
    git(root, 'checkout', '-q', '-b', 'other');
    writeFileSync(join(root, 'a.txt'), 'other\n');
    git(root, 'commit', '-qam', 'other');
    git(root, 'checkout', '-q', 'main');
    writeFileSync(join(root, 'a.txt'), 'main\n');
    git(root, 'commit', '-qam', 'main');
    try {
      git(root, 'merge', '--no-edit', 'other');
    } catch {
      // the conflict leaves the merge in progress
    }
    expect(await call('git_commit', { message: 'x' })).toContain(
      'a merge is in progress',
    );
  });

  it('reports the notice and emits a repo change after a commit', async () => {
    setup({ commit: { confirm: 'never' } });
    writeFileSync(join(root, 'a.txt'), 'two\n');
    git(root, 'add', 'a.txt');
    await call('git_commit', { message: 'Change a' });
    expect(events.map(([name]) => name)).toContain(GIT_REPO_CHANGED);
    expect(events.map(([name]) => name)).toContain(GIT_STATUS);
  });
});

describe('git_worktree', () => {
  it('creates a worktree from a base, records it, and reports its status and next step', async () => {
    const created = await call('git_worktree', {
      action: 'create',
      slug: 'task-one',
      base: 'main',
    });
    expect(created).toContain('worktree: created');
    expect(git(root, 'config', 'branch.task-one.taskBase').trim()).toBe('main');
    const status = await call('git_worktree', {
      action: 'status',
      slug: 'task-one',
    });
    expect(status).toContain('ahead 0, behind 0 of main, clean');
    expect(status).toContain('already landed on main');
    expect(await call('git_worktree', { action: 'list' })).toContain(
      'task-one: task-one, clean',
    );
  });

  it('refuses an unknown base', async () => {
    expect(
      await call('git_worktree', {
        action: 'create',
        slug: 'bad',
        base: 'nope',
      }),
    ).toContain('"nope" is not a commit');
  });

  it('reads status of a Task worktree through the git tools', async () => {
    await call('git_worktree', {
      action: 'create',
      slug: 'reader',
      base: 'main',
    });
    const text = await call('git_status', { worktree: 'reader' });
    expect(text).toContain('task reader at');
    expect(text).toContain('working tree clean');
  });

  it('finish stops at the checks when none are configured', async () => {
    await call('git_worktree', {
      action: 'create',
      slug: 'finisher',
      base: 'main',
    });
    const worktree = join(root, '.worktrees', 'finisher');
    writeFileSync(join(worktree, 'b.txt'), 'b\n');
    git(worktree, 'add', 'b.txt');
    git(worktree, 'commit', '-qm', 'add b');
    const text = await call('git_worktree', {
      action: 'finish',
      slug: 'finisher',
    });
    expect(text).toContain('finish stopped at checks');
    expect(text).toContain('checked: true');
  });

  it('finish stops at the land without a user to confirm', async () => {
    await call('git_worktree', {
      action: 'create',
      slug: 'lander',
      base: 'main',
    });
    const worktree = join(root, '.worktrees', 'lander');
    writeFileSync(join(worktree, 'c.txt'), 'c\n');
    git(worktree, 'add', 'c.txt');
    git(worktree, 'commit', '-qm', 'add c');
    const text = await call('git_worktree', {
      action: 'finish',
      slug: 'lander',
      checked: true,
    });
    expect(text).toContain('finish stopped at land');
    expect(text).toContain('there is no user');
    expect(git(root, 'rev-parse', 'main').trim()).not.toBe(
      git(root, 'rev-parse', 'lander').trim(),
    );
  });

  it('finish refuses uncommitted work', async () => {
    await call('git_worktree', {
      action: 'create',
      slug: 'dirty',
      base: 'main',
    });
    writeFileSync(join(root, '.worktrees', 'dirty', 'a.txt'), 'edit\n');
    expect(
      await call('git_worktree', { action: 'finish', slug: 'dirty' }),
    ).toContain('finish stopped at commit');
  });

  it('removes a clean, landed worktree and keeps its branch', async () => {
    await call('git_worktree', {
      action: 'create',
      slug: 'gone',
      base: 'main',
    });
    expect(
      await call('git_worktree', { action: 'remove', slug: 'gone' }),
    ).toContain('branch gone is kept');
    expect(git(root, 'branch', '--list', 'gone').trim()).toBe('gone');
  });
});

describe('git_merge and git_rebase', () => {
  beforeEach(async () => {
    await call('git_worktree', { action: 'create', slug: 'mr', base: 'main' });
    const worktree = join(root, '.worktrees', 'mr');
    writeFileSync(join(worktree, 'mr.txt'), 'mr\n');
    git(worktree, 'add', 'mr.txt');
    git(worktree, 'commit', '-qm', 'mr work');
  });

  it('land refuses without a user to confirm', async () => {
    expect(
      await call('git_merge', { worktree: 'mr', action: 'land' }),
    ).toContain('landing needs the user to confirm');
  });

  it('onto_base with nothing behind has nothing to rebase', async () => {
    expect(
      await call('git_rebase', { worktree: 'mr', action: 'onto_base' }),
    ).toContain('nothing to rebase');
  });

  it('onto_base refuses a rebase of published commits without a user', async () => {
    const remote = realpathSync(mkdtempSync(join(TEMP, 'git-remote-tools-')));
    try {
      git(remote, 'init', '-q', '--bare', '-b', 'main');
      git(root, 'remote', 'add', 'origin', remote);
      git(join(root, '.worktrees', 'mr'), 'push', '-q', 'origin', 'mr');
      writeFileSync(join(root, 'm.txt'), 'm\n');
      git(root, 'add', 'm.txt');
      git(root, 'commit', '-qm', 'main moves');
      expect(
        await call('git_rebase', { worktree: 'mr', action: 'onto_base' }),
      ).toContain('needs the user to confirm');
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('continue and abort refuse when no operation is in progress', async () => {
    expect(
      await call('git_rebase', { worktree: 'mr', action: 'continue' }),
    ).toContain('no rebase is in progress');
    expect(
      await call('git_merge', { worktree: 'mr', action: 'abort' }),
    ).toContain('no merge is in progress');
  });

  it('undo refuses without a user to confirm', async () => {
    expect(
      await call('git_rebase', { worktree: 'mr', action: 'undo' }),
    ).toContain('no backup ref');
  });

  it('a worktree slug that is not a Task worktree is refused', async () => {
    expect(
      await call('git_merge', { worktree: 'ghost', action: 'from_base' }),
    ).toContain('no Task worktree "ghost"');
  });
});

describe('refusals without a repository', () => {
  it('git_status says it is not in a repository', async () => {
    const outside = realpathSync(mkdtempSync(join(TEMP, 'git-none-tools-')));
    try {
      expect(await call('git_status', {}, outside)).toContain(
        'not inside a git working tree',
      );
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('read tools', () => {
  it('git_diff returns no differences on a clean tree and the patch after an edit', async () => {
    expect(await call('git_diff', {})).toBe('git: no differences');
    writeFileSync(join(root, 'a.txt'), 'changed\n');
    const text = await call('git_diff', { stat: true });
    expect(text).toContain('1 file(s)');
    expect(text).toContain('a.txt');
  });

  it('git_log refuses a revision that looks like an option', async () => {
    expect(await call('git_log', { revision: '--output=x' })).toContain(
      'cannot start with "-"',
    );
  });

  it('git_show returns the commit header', async () => {
    const text = await call('git_show', { revision: 'HEAD', stat: true });
    expect(text).toContain('init');
  });

  it('git_blame attributes lines', async () => {
    expect(await call('git_blame', { path: 'a.txt' })).toContain('one');
  });

  it('git_branch lists main as current', async () => {
    expect(await call('git_branch', {})).toContain('* main');
  });
});

function answer(value: boolean): void {
  dialog.answer = value;
}

async function taskWithCommit(slug: string, file: string): Promise<string> {
  await call('git_worktree', { action: 'create', slug, base: 'main' });
  const worktree = join(root, '.worktrees', slug);
  writeFileSync(join(worktree, file), `${file}\n`);
  git(worktree, 'add', file);
  git(worktree, 'commit', '-qm', `add ${file}`);
  return worktree;
}

describe('confirmed actions', () => {
  it('commits when the user confirms, and refuses when the user declines', async () => {
    writeFileSync(join(root, 'a.txt'), 'two\n');
    git(root, 'add', 'a.txt');
    answer(true);
    expect(
      await call('git_commit', { message: 'Change a' }, root, true),
    ).toContain('committed 1 file(s)');
    expect(git(root, 'log', '-1', '--format=%s').trim()).toBe('Change a');
    writeFileSync(join(root, 'a.txt'), 'three\n');
    git(root, 'add', 'a.txt');
    answer(false);
    expect(await call('git_commit', { message: 'Nope' }, root, true)).toBe(
      'git: refused: the user declined the commit',
    );
    expect(git(root, 'log', '-1', '--format=%s').trim()).toBe('Change a');
  });

  it('lands the task on the base when the user confirms', async () => {
    await taskWithCommit('land-yes', 'y.txt');
    answer(true);
    expect(
      await call(
        'git_merge',
        { worktree: 'land-yes', action: 'land' },
        root,
        true,
      ),
    ).toBe('git: landed 1 commit(s) on main');
    expect(git(root, 'rev-parse', 'main').trim()).toBe(
      git(root, 'rev-parse', 'land-yes').trim(),
    );
  });

  it('does not land when the user declines', async () => {
    await taskWithCommit('land-no', 'n.txt');
    answer(false);
    expect(
      await call(
        'git_merge',
        { worktree: 'land-no', action: 'land' },
        root,
        true,
      ),
    ).toBe('git: refused: landing needs the user to confirm');
    expect(git(root, 'rev-parse', 'main').trim()).not.toBe(
      git(root, 'rev-parse', 'land-no').trim(),
    );
  });

  it('finish lands and removes the worktree when the user confirms the land', async () => {
    await taskWithCommit('finish-yes', 'f.txt');
    answer(true);
    const text = await call(
      'git_worktree',
      { action: 'finish', slug: 'finish-yes', checked: true },
      root,
      true,
    );
    expect(text).toContain('finish: landed finish-yes on main and removed');
    expect(git(root, 'rev-parse', 'main').trim()).toBe(
      git(root, 'rev-parse', 'finish-yes').trim(),
    );
    expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain(
      'finish-yes',
    );
  });

  it('finish stops at the land when the user declines it', async () => {
    await taskWithCommit('finish-no', 'g.txt');
    answer(false);
    expect(
      await call(
        'git_worktree',
        { action: 'finish', slug: 'finish-no', checked: true },
        root,
        true,
      ),
    ).toBe(
      'finish stopped at land: the user declined\nresume: git_worktree finish finish-no',
    );
  });

  it('removes a worktree with unmerged commits when the user confirms, and keeps it when declined', async () => {
    await taskWithCommit('rm-yes', 'r.txt');
    answer(true);
    expect(
      await call(
        'git_worktree',
        { action: 'remove', slug: 'rm-yes' },
        root,
        true,
      ),
    ).toContain('branch rm-yes is kept');
    await taskWithCommit('rm-no', 'q.txt');
    answer(false);
    expect(
      await call(
        'git_worktree',
        { action: 'remove', slug: 'rm-no' },
        root,
        true,
      ),
    ).toContain('the user declined');
    expect(git(root, 'worktree', 'list', '--porcelain')).toContain('rm-no');
  });

  it('rebases onto the base when the user confirms a rewrite of published commits', async () => {
    const remote = realpathSync(mkdtempSync(join(TEMP, 'git-remote-yes-')));
    try {
      git(remote, 'init', '-q', '--bare', '-b', 'main');
      git(root, 'remote', 'add', 'origin', remote);
      const worktree = await taskWithCommit('pub', 'p.txt');
      git(worktree, 'push', '-q', 'origin', 'pub');
      writeFileSync(join(root, 'm.txt'), 'm\n');
      git(root, 'add', 'm.txt');
      git(root, 'commit', '-qm', 'main moves');
      answer(true);
      expect(
        await call(
          'git_rebase',
          { worktree: 'pub', action: 'onto_base' },
          root,
          true,
        ),
      ).toContain('rebased pub onto main');
      expect(git(worktree, 'log', '-1', '--format=%s').trim()).toBe(
        'add p.txt',
      );
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('refuses the rebase of published commits when the user declines', async () => {
    const remote = realpathSync(mkdtempSync(join(TEMP, 'git-remote-no-')));
    try {
      git(remote, 'init', '-q', '--bare', '-b', 'main');
      git(root, 'remote', 'add', 'origin', remote);
      const worktree = await taskWithCommit('pub-no', 'p.txt');
      git(worktree, 'push', '-q', 'origin', 'pub-no');
      writeFileSync(join(root, 'm.txt'), 'm\n');
      git(root, 'add', 'm.txt');
      git(root, 'commit', '-qm', 'main moves');
      answer(false);
      expect(
        await call(
          'git_rebase',
          { worktree: 'pub-no', action: 'onto_base' },
          root,
          true,
        ),
      ).toBe(
        'git: refused: the rebase rewrites published commits and needs the user to confirm',
      );
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('undoes a rebase to its backup when the user confirms', async () => {
    const worktree = await taskWithCommit('undo', 'u.txt');
    const before = git(worktree, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(root, 'm.txt'), 'm\n');
    git(root, 'add', 'm.txt');
    git(root, 'commit', '-qm', 'main moves');
    answer(true);
    expect(
      await call(
        'git_rebase',
        { worktree: 'undo', action: 'onto_base' },
        root,
        true,
      ),
    ).toContain('rebased undo onto main');
    expect(git(worktree, 'rev-parse', 'HEAD').trim()).not.toBe(before);
    expect(
      await call(
        'git_rebase',
        { worktree: 'undo', action: 'undo' },
        root,
        true,
      ),
    ).toContain('is back at');
    expect(git(worktree, 'rev-parse', 'HEAD').trim()).toBe(before);
  });

  it('refuses the undo when the user declines', async () => {
    const worktree = await taskWithCommit('undo-no', 'v.txt');
    writeFileSync(join(root, 'm.txt'), 'm\n');
    git(root, 'add', 'm.txt');
    git(root, 'commit', '-qm', 'main moves');
    answer(true);
    await call(
      'git_rebase',
      { worktree: 'undo-no', action: 'onto_base' },
      root,
      true,
    );
    const rebased = git(worktree, 'rev-parse', 'HEAD').trim();
    answer(false);
    expect(
      await call(
        'git_rebase',
        { worktree: 'undo-no', action: 'undo' },
        root,
        true,
      ),
    ).toBe('git: refused: the undo needs the user to confirm');
    expect(git(worktree, 'rev-parse', 'HEAD').trim()).toBe(rebased);
  });

  it('aborts a conflicted rebase only when the user confirms', async () => {
    const worktree = await taskWithCommit('abort-rb', 'a.txt');
    writeFileSync(join(worktree, 'a.txt'), 'task\n');
    git(worktree, 'commit', '-qam', 'task edit');
    writeFileSync(join(root, 'a.txt'), 'main\n');
    git(root, 'commit', '-qam', 'main edit');
    answer(true);
    await call(
      'git_rebase',
      { worktree: 'abort-rb', action: 'onto_base' },
      root,
      true,
    );
    answer(false);
    expect(
      await call(
        'git_rebase',
        { worktree: 'abort-rb', action: 'abort' },
        root,
        true,
      ),
    ).toBe('git: refused: abort the rebase needs the user to confirm');
    answer(true);
    expect(
      await call(
        'git_rebase',
        { worktree: 'abort-rb', action: 'abort' },
        root,
        true,
      ),
    ).toBe('git: abort the rebase done');
  });

  it('aborts a conflicted merge only when the user confirms', async () => {
    const worktree = await taskWithCommit('abort-mg', 'b.txt');
    writeFileSync(join(worktree, 'b.txt'), 'task\n');
    git(worktree, 'commit', '-qam', 'task edit');
    writeFileSync(join(root, 'b.txt'), 'main\n');
    git(root, 'add', 'b.txt');
    git(root, 'commit', '-qm', 'main edit');
    answer(true);
    expect(
      await call(
        'git_merge',
        { worktree: 'abort-mg', action: 'from_base' },
        root,
        true,
      ),
    ).toContain('merge from main stopped');
    answer(false);
    expect(
      await call(
        'git_merge',
        { worktree: 'abort-mg', action: 'abort' },
        root,
        true,
      ),
    ).toBe('git: refused: the abort needs the user to confirm');
    answer(true);
    expect(
      await call(
        'git_merge',
        { worktree: 'abort-mg', action: 'abort' },
        root,
        true,
      ),
    ).toBe('git: merge aborted');
  });
});
