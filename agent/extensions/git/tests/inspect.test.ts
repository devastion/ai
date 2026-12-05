import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFakePiCore, deferred } from '@devastion/pi-lib/testing';
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { describe, expect, it, vi } from 'vitest';

import registerGit from '../index.ts';

type Operation = 'head' | 'staged-stat' | 'history';
type InspectTool = {
  name: string;
  exposure: string;
  reachesTools: (input: Record<string, unknown>) => readonly string[];
  execute: (
    id: string,
    params: { operation: Operation },
    signal: AbortSignal | undefined,
    update: undefined,
    ctx: ExtensionToolContext,
  ) => Promise<{ content: unknown; isError?: boolean }>;
};

function harness() {
  const core = createFakePiCore<InspectTool>();
  registerGit(core.api);
  const tool = core.tools.get('git_inspect');
  if (!tool) {
    throw new Error('git_inspect missing');
  }
  return tool;
}

function cleanEnv(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return {
    ...env,
    HOME: '/nonexistent',
    XDG_CONFIG_HOME: '/nonexistent',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'git-inspect-'));
  const env = cleanEnv();
  function git(...args: string[]): string {
    return execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], { cwd: dir, env, encoding: 'utf8' });
  }
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  return {
    dir,
    env,
    git,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function run(operation: Operation, cwd: string, env: NodeJS.ProcessEnv) {
  const executeTool = vi.fn<ExtensionToolContext['executeTool']>((_name, args) => {
    const { command } = args as { command: string };
    const result = spawnSync('/bin/sh', ['-c', command], { cwd, env, encoding: 'utf8' });
    return Promise.resolve({
      toolCall: { type: 'toolCall' as const, id: 'nested', name: 'bash', arguments: {} },
      result: { content: [{ type: 'text' as const, text: result.stdout + result.stderr }], details: {} },
      isError: result.status !== 0,
    });
  });
  const result = await harness().execute('id', { operation }, undefined, undefined, {
    executeTool,
  } as unknown as ExtensionToolContext);
  return { result, text: (result.content as Array<{ text: string }>)[0]?.text ?? '', executeTool };
}

describe('git_inspect', () => {
  it.each([
    ['head', 'symbolic-ref --quiet HEAD'],
    [
      'staged-stat',
      "diff --cached --stat --no-relative --ignore-submodules=none --no-renames --no-ext-diff --no-textconv -- ':(top)'",
    ],
    ['history', "log -30 --no-merges --no-show-signature --format='%h %s' --no-ext-diff --no-textconv"],
  ] as const)('forwards %s to callable bash', async (operation, expected) => {
    const tool = harness();
    const { signal } = new AbortController();
    const result = { content: [{ type: 'text', text: 'output' }], details: {} };
    const executeTool = vi
      .fn<
        (name: string, args: { command: string; timeout: number }, options: { signal: AbortSignal }) => Promise<unknown>
      >()
      .mockResolvedValue({ result, isError: false });
    const actual = await tool.execute('id', { operation }, signal, undefined, {
      executeTool,
    } as unknown as ExtensionToolContext);

    const command = executeTool.mock.calls[0]?.[1].command ?? '';

    expect(tool.exposure).toBe('model-only');
    expect(tool.reachesTools({})).toStrictEqual(['bash']);
    expect(executeTool).toHaveBeenCalledExactlyOnceWith('bash', { command, timeout: 10 }, { signal });
    expect(command).toContain(
      '--no-lazy-fetch --no-optional-locks --no-pager -c core.fsmonitor=false -c log.showSignature=false',
    );
    expect(command).toContain(expected);
    expect(actual).toStrictEqual(result);
  });

  it.each(['blocked by guard', 'readonly denied', 'unknown tool bash', 'aborted', 'command failed'])(
    'preserves %s without fallback',
    async (message) => {
      const result = { content: [{ type: 'text', text: message }], details: {} };
      const executeTool = vi.fn<() => Promise<unknown>>().mockResolvedValue({ result, isError: true });
      const actual = await harness().execute('id', { operation: 'head' }, undefined, undefined, {
        executeTool,
      } as unknown as ExtensionToolContext);

      expect(actual).toStrictEqual({ ...result, isError: true });
      expect(executeTool).toHaveBeenCalledExactlyOnceWith('bash', expect.anything(), {});
    },
  );

  it('fails when aborted while a nested call is pending', async () => {
    const waiting = deferred<{
      result: { content: Array<{ type: string; text: string }>; details: object };
      isError: boolean;
    }>();
    const executeTool = vi.fn<() => Promise<unknown>>().mockReturnValue(waiting.promise);
    const controller = new AbortController();
    const pending = harness().execute('id', { operation: 'history' }, controller.signal, undefined, {
      executeTool,
    } as unknown as ExtensionToolContext);
    controller.abort();
    waiting.resolve({ result: { content: [{ type: 'text', text: 'stale' }], details: {} }, isError: false });

    await expect(pending).resolves.toStrictEqual({
      content: [{ type: 'text', text: 'git_inspect aborted' }],
      details: {},
      isError: true,
    });
  });

  it('reports rejected nested calls as errors', async () => {
    const executeTool = vi.fn<() => Promise<unknown>>().mockRejectedValue(new Error('aborted'));
    const actual = await harness().execute('id', { operation: 'history' }, undefined, undefined, {
      executeTool,
    } as unknown as ExtensionToolContext);

    expect(actual).toStrictEqual({ content: [{ type: 'text', text: 'aborted' }], details: {}, isError: true });
  });

  it('reports unborn and detached heads through POSIX shell', async () => {
    const f = fixture();
    try {
      const head = await run('head', f.dir, f.env);

      expect(head.result.isError).not.toStrictEqual(true);
      expect(head.text).toContain('# branch.oid (initial)');
      expect(head.text).toContain('# branch.head ');

      writeFileSync(join(f.dir, 'one'), 'one');
      f.git('add', 'one');
      f.git('commit', '-qm', 'first');
      const oid = f.git('rev-parse', 'HEAD').trim();
      const branch = f.git('symbolic-ref', '--short', 'HEAD').trim();
      const attached = await run('head', f.dir, f.env);

      expect(attached.text).toContain(`# branch.oid ${oid}\n# branch.head ${branch}\n`);

      f.git('checkout', '-q', '--detach');
      const detached = await run('head', f.dir, f.env);

      expect(detached.result.isError).not.toStrictEqual(true);
      expect(detached.text).toContain(`# branch.oid ${oid}\n# branch.head (detached)\n`);
    } finally {
      f.cleanup();
    }
  });

  it('does not invoke clean filters when a tracked file is stat-dirty', async () => {
    const f = fixture();
    try {
      const sentinel = join(f.dir, 'sentinel');
      writeFileSync(join(f.dir, '.gitattributes'), 'tracked filter=sentinel\n');
      writeFileSync(join(f.dir, 'tracked'), 'original\n');
      f.git('add', '.gitattributes', 'tracked');
      f.git('commit', '-qm', 'first');
      f.git('config', 'filter.sentinel.clean', `touch '${sentinel}'; cat`);
      writeFileSync(join(f.dir, 'tracked'), 'modified\n');

      const head = await run('head', f.dir, f.env);

      expect(head.result.isError).not.toStrictEqual(true);
      expect(head.text).toContain(`# branch.oid ${f.git('rev-parse', 'HEAD').trim()}`);
      expect(existsSync(sentinel)).toStrictEqual(false);
    } finally {
      f.cleanup();
    }
  });

  it('overrides unsafe helpers and staging configuration from a subdirectory', async () => {
    const f = fixture();
    try {
      const sentinel = join(f.dir, 'sentinel');
      const helper = join(f.dir, 'helper');
      writeFileSync(helper, `#!/bin/sh\ntouch '${sentinel}'\n`, { mode: 0o755 });
      f.git('config', 'core.fsmonitor', helper);
      f.git('config', 'log.showSignature', 'true');
      f.git('config', 'gpg.program', helper);
      f.git('config', 'diff.external', helper);
      f.git('config', 'diff.relative', 'true');
      f.git('config', 'diff.ignoreSubmodules', 'all');
      mkdirSync(join(f.dir, 'sub'));
      writeFileSync(join(f.dir, 'outside'), 'outside');
      f.git('-c', 'core.fsmonitor=false', 'add', 'outside');
      f.git('-c', 'core.fsmonitor=false', 'commit', '-qm', 'first');
      const commit = f.git('cat-file', 'commit', 'HEAD').replace('\n\n', '\ngpgsig fake\n fake\n\n');
      const oid = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], {
        cwd: f.dir,
        env: f.env,
        input: commit,
        encoding: 'utf8',
      }).trim();
      f.git('update-ref', 'HEAD', oid);
      writeFileSync(join(f.dir, 'outside'), 'changed');
      f.git('-c', 'core.fsmonitor=false', 'add', 'outside');
      f.git('update-index', '--add', '--cacheinfo', `160000,${oid},link`);
      const stat = await run('staged-stat', join(f.dir, 'sub'), f.env);
      const head = await run('head', f.dir, f.env);
      const history = await run('history', f.dir, f.env);

      expect(stat.result.isError).not.toStrictEqual(true);
      expect(stat.text).toContain('outside');
      expect(stat.text).toContain('link');
      expect(head.result.isError).not.toStrictEqual(true);
      expect(history.result.isError).not.toStrictEqual(true);
      expect(history.text).toContain('first');
      expect(existsSync(sentinel)).toStrictEqual(false);
    } finally {
      f.cleanup();
    }
  });

  it.each(['head', 'staged-stat'] as const)(
    'fails closed for %s when Git does not support no-lazy-fetch',
    async (operation) => {
      const f = fixture();
      try {
        mkdirSync(join(f.dir, 'bin'));
        writeFileSync(join(f.dir, 'bin', 'git'), '#!/bin/sh\necho unknown option --no-lazy-fetch >&2\nexit 129\n', {
          mode: 0o755,
        });
        const result = await run(operation, f.dir, {
          ...f.env,
          PATH: `${join(f.dir, 'bin')}:${f.env['PATH'] ?? ''}`,
        });

        expect(result.result.isError).toStrictEqual(true);
        expect(result.text).toContain('unknown option --no-lazy-fetch');
        expect(result.executeTool).toHaveBeenCalledExactlyOnceWith('bash', expect.anything(), {});
      } finally {
        f.cleanup();
      }
    },
  );

  it('bounds large output and reports truncation', async () => {
    const f = fixture();
    try {
      writeFileSync(join(f.dir, 'file'), 'content');
      f.git('add', 'file');
      f.git('commit', '-qm', 'x'.repeat(40_000));
      const result = await run('history', f.dir, f.env);

      expect(result.result.isError).toStrictEqual(true);
      expect(result.text).toContain('[git_inspect output truncated]');
      expect(result.text.length).toBeLessThan(33_000);
    } finally {
      f.cleanup();
    }
  });
});
