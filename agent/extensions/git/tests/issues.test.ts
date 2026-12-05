import { createFakePiCore, deferred } from '@devastion/pi-lib/testing';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIssues, issueItems, repository } from '../src/issues.ts';

function signal(): AbortSignal {
  return new AbortController().signal;
}

describe('issue completion', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('accepts only one unambiguous github remote', () => {
    expect(repository('remote.origin.url git@github.com:owner/repo.git\n')).toBe('owner/repo');
    expect(
      repository('remote.origin.url https://github.com/owner/repo\nremote.other.url https://github.com/owner/repo'),
    ).toBeUndefined();
    expect(repository('remote.origin.url https://user:pass@github.com/owner/repo')).toBeUndefined();
    expect(repository('remote.origin.url https://github.com/owner/repo/extra')).toBeUndefined();
  });

  it('validates issues and strips terminal control characters', () => {
    expect(issueItems('{', '#')).toStrictEqual([]);
    expect(
      issueItems(
        JSON.stringify([
          { number: -1, title: 'bad' },
          { number: 42, title: 'hello\u001B[31m\u202Eworld' },
        ]),
        '#',
      ),
    ).toStrictEqual([{ value: '#42', label: '#42', description: 'hello [31m world' }]);
  });

  it('does not execute when disabled, untrusted or ssh status is unknown', async () => {
    const core = createFakePiCore();
    const execute = vi.fn<() => Promise<string>>(() => Promise.resolve(''));
    const complete = createIssues(core.api, execute);
    const ctx = { cwd: '/tmp', mode: 'tui', hasUI: true, isProjectTrusted: () => false } as ExtensionContext;
    await core.emit('session_start', {}, ctx);
    await complete(ctx, '#123', signal());
    vi.stubEnv('PI_GITHUB_ISSUE_COMPLETION', '1');
    await complete(ctx, '#123', signal());
    core.api.events.emit('ssh/status/v1', { active: null });
    await complete(ctx, '#123', signal());

    expect(execute).not.toHaveBeenCalled();
  });

  it('discards results after ssh, trust or session changes', async () => {
    vi.stubEnv('PI_GITHUB_ISSUE_COMPLETION', '1');
    for (const change of ['ssh', 'trust', 'session'] as const) {
      const core = createFakePiCore();
      let trusted = true;
      const result = deferred<string>();
      const execute = vi.fn<() => Promise<string>>(() => result.promise);
      const complete = createIssues(core.api, execute);
      const ctx = { cwd: '/tmp', mode: 'tui', hasUI: true, isProjectTrusted: () => trusted } as ExtensionContext;
      await core.emit('session_start', {}, ctx);
      core.api.events.emit('ssh/status/v1', { active: null });
      const pending = complete(ctx, '#', signal());
      if (change === 'ssh') {
        core.api.events.emit('ssh/status/v1', { active: { host: 'remote' } });
      }
      if (change === 'trust') {
        trusted = false;
      }
      if (change === 'session') {
        await core.emit('session_shutdown', {}, ctx);
      }
      result.resolve('remote.origin.url https://github.com/o/r');

      await expect(pending).resolves.toStrictEqual([]);
      expect(execute).toHaveBeenCalledWith(
        'git',
        ['config', '--local', '--get-regexp', String.raw`^remote\..*\.url$`],
        '/tmp',
        expect.any(AbortSignal),
      );
      expect(execute.mock.calls[1]).toBeUndefined();
    }
  });

  it('uses fixed arguments and filters results', async () => {
    vi.stubEnv('PI_GITHUB_ISSUE_COMPLETION', '1');
    const core = createFakePiCore();
    const execute = vi
      .fn<(command: string, args: string[], cwd: string, signal: AbortSignal) => Promise<string>>()
      .mockResolvedValueOnce('remote.origin.url https://github.com/o/r.git')
      .mockResolvedValueOnce(JSON.stringify([{ number: 123, title: 'Example' }]));
    const complete = createIssues(core.api, execute);
    const ctx = { cwd: '/tmp', mode: 'tui', hasUI: true, isProjectTrusted: () => true } as ExtensionContext;
    await core.emit('session_start', {}, ctx);
    core.api.events.emit('ssh/status/v1', { active: null });

    await expect(complete(ctx, '#exa', signal())).resolves.toStrictEqual([
      { value: '#123', label: '#123', description: 'Example' },
    ]);
    expect(execute.mock.calls[1]?.[1]).toStrictEqual([
      'issue',
      'list',
      '--repo',
      'github.com/o/r',
      '--state',
      'open',
      '--limit',
      '50',
      '--json',
      'number,title',
    ]);
  });

  it.each([
    [
      { number: 123, title: 'Older issue', state: 'OPEN' },
      [{ value: '#123', label: '#123', description: 'Older issue' }],
    ],
    [{ number: 123, title: 'Closed', state: 'CLOSED' }, []],
    [{ number: 124, title: 'Wrong', state: 'OPEN' }, []],
    [{ number: '123', title: 'Invalid', state: 'OPEN' }, []],
  ])('looks up exact numeric issues and validates the response', async (response, expected) => {
    vi.stubEnv('PI_GITHUB_ISSUE_COMPLETION', '1');
    const core = createFakePiCore();
    const execute = vi
      .fn<(command: string, args: string[], cwd: string, signal: AbortSignal) => Promise<string>>()
      .mockResolvedValueOnce('remote.origin.url https://github.com/o/r.git')
      .mockResolvedValueOnce(JSON.stringify(response));
    const complete = createIssues(core.api, execute);
    const ctx = { cwd: '/tmp', mode: 'tui', hasUI: true, isProjectTrusted: () => true } as ExtensionContext;
    await core.emit('session_start', {}, ctx);
    core.api.events.emit('ssh/status/v1', { active: null });

    await expect(complete(ctx, '#123', signal())).resolves.toStrictEqual(expected);
    expect(execute.mock.calls[1]?.[1]).toStrictEqual([
      'issue',
      'view',
      '123',
      '--repo',
      'github.com/o/r',
      '--json',
      'number,title,state',
    ]);
  });
});
