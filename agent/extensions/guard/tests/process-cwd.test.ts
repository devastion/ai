import { describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import { nodePathDeps } from '../src/paths.ts';
import type { PathDeps } from '../src/paths.ts';
import { decide } from '../src/policy.ts';
import { placeCwd } from '../src/tools.ts';

/** A file system where only the listed symlinks exist (`link -> target`, also as a prefix). */
function fakeDeps(links: Record<string, string> = {}): PathDeps {
  return {
    ...nodePathDeps,
    homedir: () => '/home/u',
    realpath: (target) => {
      for (const [link, real] of Object.entries(links)) {
        if (target === link || target.startsWith(`${link}/`)) {
          return `${real}${target.slice(link.length)}`;
        }
      }
      return target;
    },
  };
}

describe('guard and the cwd of the process tool', () => {
  it('resolves path tokens against the call cwd only for start and restart with a command', () => {
    const start = { action: 'start' };

    expect(placeCwd('process', { ...start, cwd: 'app' }, '/repo', fakeDeps())).toBe('/repo/app');
    expect(placeCwd('process', { ...start, cwd: '/tmp/x' }, '/repo', fakeDeps())).toBe('/tmp/x');
    expect(placeCwd('bash', { ...start, cwd: 'app' }, '/repo', fakeDeps())).toBe('/repo');
    expect(placeCwd('process', start, '/repo', fakeDeps())).toBe('/repo');

    const restart = { action: 'restart', cwd: 'app' };

    expect(placeCwd('process', { ...restart, command: 'x' }, '/repo', fakeDeps())).toBe('/repo/app');
    expect(placeCwd('process', restart, '/repo', fakeDeps())).toBe('/repo');

    for (const action of ['send', 'logs', 'stop', 'list']) {
      expect(placeCwd('process', { action, cwd: 'app' }, '/repo', fakeDeps())).toBe('/repo');
    }
  });

  it('resolves a symlinked cwd to its real directory, like the process extension', () => {
    const deps = fakeDeps({ '/repo/link': '/home/u' });

    expect(placeCwd('process', { action: 'start', cwd: 'link' }, '/repo', deps)).toBe('/home/u');
    expect(placeCwd('process', { action: 'start', cwd: 'link/sub' }, '/repo', deps)).toBe('/home/u/sub');
  });

  it('cannot hide ~/.aws behind a fake cwd', () => {
    const deps = fakeDeps({ '/repo/up': '/home/u' });
    const verdict = decide(
      { toolName: 'process', input: { action: 'start', name: 'x', command: 'cat .aws/credentials', cwd: 'up' } },
      defaultConfig(),
      { cwd: '/repo', deps },
    );

    expect(verdict.decision).not.toBe('allow');

    const plain = decide(
      { toolName: 'process', input: { action: 'start', name: 'x', command: 'cat .aws/credentials' } },
      defaultConfig(),
      { cwd: '/repo', deps },
    );

    // Control: the same command in the project itself reads /repo/.aws, which is not secret.
    expect(plain.decision).toBe('allow');
  });

  it('ignores a cwd on actions that run nothing', () => {
    const deps = fakeDeps({ '/repo/up': '/home/u' });
    const verdict = decide({ toolName: 'process', input: { action: 'logs', name: 'x', cwd: 'up' } }, defaultConfig(), {
      cwd: '/repo',
      deps,
    });

    expect(verdict).toStrictEqual({ decision: 'allow' });
  });
});
