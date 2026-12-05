import { delimiter } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { nameArgs } from '../src/command.ts';
import { resolveBinary, resolveLauncher } from '../src/launcher.ts';
import { result, VITEST_REPO } from './fake-pi.ts';
import { harnessWith, NODE_REPO, PASSING_VITEST, PYTEST_REPO, textOf } from './helpers.ts';

const JEST_REPO = {
  files: { '/repo/.git/HEAD': '', '/repo/jest.config.js': '', '/repo/package.json': '{}' },
  bins: ['/repo/node_modules/.bin/jest'],
};

const EVIL = '--import=data:text/javascript,process.exit(7)';

describe('target safety', () => {
  const runners = [
    ['vitest', VITEST_REPO],
    ['jest', JEST_REPO],
    ['node', NODE_REPO],
    ['pytest', PYTEST_REPO],
  ] as const;

  it.each(runners)('%s: refuses a target that starts with "-" and runs nothing', async (_name, repo) => {
    const h = harnessWith(repo, () => ({ report: PASSING_VITEST }));
    const r = await h.run({ targets: [EVIL] });

    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toContain(`target "${EVIL}"`);
    expect(h.calls).toHaveLength(0);
  });

  it('refuses a target outside the project, absolute or with ..', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    for (const target of ['../other/a.test.ts', '/etc/passwd', 'src/../../x']) {
      const r = await h.run({ targets: [target] });

      expect(r.isError).toStrictEqual(true);
      expect(textOf(r)).toContain(`target "${target}" is outside the project`);
    }

    expect(h.calls).toHaveLength(0);
  });

  it('accepts an absolute target inside the project as a relative path', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    const r = await h.run({ targets: ['/repo/src/a.test.ts'] });

    expect(r.isError).toStrictEqual(false);
    expect(h.calls[0]?.args.at(-1)).toBe('src/a.test.ts');
  });

  it('refuses an override cwd outside the project', async () => {
    const override = JSON.stringify({ runner: 'jest', command: ['jest'], cwd: '../elsewhere' });
    const h = harnessWith({ files: { ...VITEST_REPO.files, '/repo/.pi/test-run.json': override } }, () => ({
      report: PASSING_VITEST,
    }));
    const r = await h.run();

    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toContain('override cwd "../elsewhere" is outside the project');
    expect(h.calls).toHaveLength(0);
  });
});

describe('name safety', () => {
  it('uses the = long form for vitest and jest when the pattern starts with "-"', () => {
    expect(nameArgs('vitest', '-x')).toStrictEqual(['--testNamePattern=-x']);
    expect(nameArgs('jest', '-x')).toStrictEqual(['--testNamePattern=-x']);
    expect(nameArgs('jest', 'refresh')).toStrictEqual(['-t', 'refresh']);
    expect(nameArgs('node', '-x')).toStrictEqual(['--test-name-pattern=-x']);
  });

  it('refuses a pytest -k expression that starts with "-"', async () => {
    const h = harnessWith(PYTEST_REPO, () => ({ report: PASSING_VITEST }));
    const r = await h.run({ name: '--rootdir=/x' });

    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toContain('name "--rootdir=/x"');
    expect(h.calls).toHaveLength(0);
  });
});

describe('exit code without failures', () => {
  it('is an error with the exit code and the output tail, not a clean pass', async () => {
    const h = harnessWith(VITEST_REPO, () => ({
      report: PASSING_VITEST,
      exec: { stdout: 'coverage threshold not met', stderr: '', code: 1, killed: false, truncated: false },
    }));
    const r = await h.run();

    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toContain('vitest · 1 passed');
    expect(textOf(r)).toContain('coverage threshold not met');
    expect(textOf(r)).toContain('exit 1');
  });
});

describe('listener safety', () => {
  it('a throwing result listener does not fail the tool', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST, exec: result('', 0) }));
    h.core.events.on('test-run/result/v1', () => {
      throw new Error('boom');
    });
    const r = await h.run();

    expect(r.isError).toStrictEqual(false);
  });
});

describe('launcher details', () => {
  const detected = { runner: 'vitest', root: '/r/pkg', pm: 'pnpm', uv: false, nodeGlobs: [] } as const;

  it('skips a binary whose path contains "="', () => {
    expect(resolveBinary('/a=b/tool', '/', '/bin', () => true)).toBeUndefined();

    const env = { isExecutable: (p: string) => p === '/r/pkg/node_modules/.bin/vitest', path: '/bin' };

    expect(resolveLauncher({ ...detected, root: '/r/pkg' }, env)).toMatchObject({ kind: 'ok' });

    const eq = { isExecutable: (p: string) => p.includes('x=y'), path: undefined };

    expect(resolveLauncher({ ...detected, root: '/x=y' }, eq)).toMatchObject({ kind: 'missing' });
  });

  it('skips an env-unsafe PATH candidate before probing the next entry', () => {
    const isExecutable = vi.fn<(candidate: string) => boolean>(() => true);
    const path = ['/a=b', '/bin'].join(delimiter);

    expect(resolveBinary('tool', '/', path, isExecutable)).toBe('/bin/tool');
    expect(isExecutable.mock.calls).toStrictEqual([['/bin/tool']]);
  });

  it('stops the upward search at the git root', () => {
    const env = {
      isExecutable: (p: string) => p === '/r/node_modules/.bin/vitest',
      path: undefined,
      isRepoRoot: (dir: string) => dir === '/r/pkg',
    };

    expect(resolveLauncher(detected, env)).toMatchObject({ kind: 'missing' });
    expect(resolveLauncher(detected, { ...env, isRepoRoot: () => false })).toMatchObject({ kind: 'ok' });
  });
});

describe('/test-run detect', () => {
  const override = JSON.stringify({ runner: 'jest', command: ['tools/t', '{report}'] });
  const files = { ...VITEST_REPO.files, '/repo/.pi/test-run.json': override };

  it('shows detection and the override', async () => {
    const h = harnessWith({ files, bins: [...VITEST_REPO.bins, '/repo/tools/t'] }, () => ({}));
    await h.command('detect');
    const message = h.notifications[0]?.message ?? '';

    expect(message).toContain('runner: vitest');
    expect(message).toContain('override (.pi/test-run.json, replaces detection)\nrunner: jest');
  });

  it('notes an override ignored in an untrusted project', async () => {
    const h = harnessWith({ files, bins: VITEST_REPO.bins, trusted: false }, () => ({}));
    await h.command('detect');
    const message = h.notifications[0]?.message ?? '';

    expect(message).toContain('runner: vitest');
    expect(message).toContain('ignored: untrusted project');
  });
});
