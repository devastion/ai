import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { bisect } from '../src/index.ts';
import type { Probe } from '../src/index.ts';

let root = '';

function git(...args: Array<string>): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: root, encoding: 'utf8' },
  ).trim();
}

let serial = 0;

function commit(value: string): string {
  serial += 1;
  writeFileSync(join(root, 'value.txt'), `${value} ${String(serial)}\n`);
  git('add', 'value.txt');
  git('commit', '-qm', `value ${value}`);
  return git('rev-parse', 'HEAD');
}

function history(values: Array<string>): Array<string> {
  return values.map(commit);
}

const exits = {
  good: 0,
  bad: 1,
  skip: 125,
  crash: 200,
};

const probe: Probe = {
  command: process.execPath,
  args: [
    '-e',
    `const value = require('fs').readFileSync('value.txt', 'utf8').split(' ')[0];
     process.exit(${JSON.stringify(exits)}[value]);`,
  ],
};

beforeEach(() => {
  root = realpathSync(
    mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'git-trace-')),
  );
  git('init', '-q', '-b', 'main');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('bisect', () => {
  it('finds the first bad commit and leaves the checkout as it was', async () => {
    const commits = history([
      'good',
      'good',
      'good',
      'good',
      'bad',
      'bad',
      'bad',
      'bad',
    ]);
    writeFileSync(join(root, 'untracked.txt'), 'keep\n');
    const statusBefore = git('status', '--porcelain');

    const report = await bisect(root, commits[0], 'HEAD', probe);

    expect(report).toMatchObject({
      ok: true,
      good: commits[0],
      bad: commits[7],
      commits: 7,
      first: commits[4],
      remaining: [],
    });
    expect(report.steps.length).toBeGreaterThan(0);
    expect(git('status', '--porcelain')).toBe(statusBefore);
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('worktree', 'list', '--porcelain')).not.toContain('bisect-');
    expect(git('for-each-ref', 'refs/bisect')).toBe('');
  });

  it('reports the bad endpoint when it is the only commit after good', async () => {
    const commits = history(['good', 'bad']);

    const report = await bisect(root, commits[0], commits[1], probe);

    expect(report).toMatchObject({ ok: true, first: commits[1], steps: [] });
  });

  it('lists the remaining commits when skipped ones hide the first bad', async () => {
    const commits = history(['good', 'skip', 'skip', 'bad']);

    const report = await bisect(root, commits[0], commits[3], probe);

    expect(report.ok).toBe(true);
    expect(report).toMatchObject({ first: undefined });
    expect(report.ok && [...report.remaining].sort()).toEqual(
      commits.slice(1).sort(),
    );
    expect(report.steps.every((step) => step.verdict === 'skip')).toBe(true);
  });

  it('refuses when good is not an ancestor of bad', async () => {
    commit('good');
    git('switch', '-qc', 'side');
    const side = commit('good');
    git('switch', '-q', 'main');
    const main = commit('bad');

    const report = await bisect(root, side, main, probe);

    expect(report).toMatchObject({ ok: false });
    expect(!report.ok && report.reason).toContain('is not an ancestor');
  });

  it('refuses when the probe passes at the bad endpoint', async () => {
    const commits = history(['good', 'good']);

    const report = await bisect(root, commits[0], commits[1], probe);

    expect(!report.ok && report.reason).toContain(
      'does not reproduce the failure',
    );
  });

  it('refuses when the probe fails at the good endpoint', async () => {
    const commits = history(['bad', 'bad']);

    const report = await bisect(root, commits[0], commits[1], probe);

    expect(!report.ok && report.reason).toContain('pick an older good commit');
  });

  it('stops when the probe exits above 127', async () => {
    const commits = history(['good', 'crash', 'crash', 'bad']);

    const report = await bisect(root, commits[0], commits[3], probe);

    expect(report).toMatchObject({ ok: false });
    expect(!report.ok && report.reason).toContain('exited with 200');
    expect(git('worktree', 'list', '--porcelain')).not.toContain('bisect-');
  });

  it('refuses a ref that is not a commit', async () => {
    commit('good');

    const report = await bisect(root, 'missing', 'HEAD', probe);

    expect(!report.ok && report.reason).toBe('missing is not a commit');
  });
});
