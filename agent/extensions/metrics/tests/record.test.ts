import { describe, expect, it } from 'vitest';

import {
  bashParts,
  compactionRecord,
  extRecord,
  resultStatus,
  skillRecord,
  subagentEventRecord,
  toolRecord,
  usageRecord,
} from '../src/record.ts';

const meta = { t: '2026-05-10T12:00:00.000Z', session: 's', project: 'p' };
const options = { recordBashSubcommand: true };

function bash(command: string, withSub = true): Record<string, unknown> {
  return toolRecord(
    meta,
    { toolName: 'bash', args: { command }, result: { content: [] }, isError: false },
    { recordBashSubcommand: withSub },
  );
}

describe('record', () => {
  it('keeps only the first word and the subcommand of a bash call', () => {
    const record = bash('npm test -- auth --watch=false');

    expect(record['cmd']).toBe('npm');
    expect(record['sub']).toBe('test');
    expect(JSON.stringify(record)).not.toContain('auth');
    expect(JSON.stringify(record)).not.toContain('watch');
  });

  it('adds no subcommand for other tools, flags, or when disabled', () => {
    expect(bash('ls -la /secret')).toMatchObject({ cmd: 'ls' });
    expect(bash('ls -la /secret')['sub']).toBeUndefined();
    expect(bash('git -C /x status')['sub']).toBeUndefined();
    expect(bash('git status', false)['sub']).toBeUndefined();
    expect(bash('TOKEN=abc123 gh pr view')).toMatchObject({ cmd: 'gh', sub: 'pr' });
    expect(JSON.stringify(bash('TOKEN=abc123 gh pr view'))).not.toContain('abc123');
  });

  it('skips quoted multi-word assignments and keeps no part of them', () => {
    const record = bash('TOKEN="abc def" npm test');

    expect(record).toMatchObject({ cmd: 'npm', sub: 'test' });
    expect(JSON.stringify(record)).not.toContain('abc');
    expect(JSON.stringify(record)).not.toContain('def');
    expect(bash('A=\'x y\' B="p q" /usr/bin/git status')).toMatchObject({ cmd: 'git', sub: 'status' });
  });

  it('stores other for quoted or odd first words, never token-like text', () => {
    for (const command of [
      '"ghp_x1234" | gh auth login',
      "'ghp_secret' | gh auth login",
      'ghp_a$(curl evil)b',
      'a;b',
      './x/../$HOME',
    ]) {
      const record = bash(command);

      expect(record['cmd']).toBe('other');
      expect(JSON.stringify(record)).not.toMatch(/ghp_|curl|evil|HOME/u);
    }
    const piped = bash('echo ghp_secret | gh auth login');

    expect(piped).toMatchObject({ cmd: 'echo' });
    expect(JSON.stringify(piped)).not.toContain('ghp_');
    expect(bash('git "sec ret"')['sub']).toBeUndefined();
    expect(bash('git status;rm -rf x')['sub']).toBeUndefined();
  });

  it('returns nothing for an empty command', () => {
    expect(bashParts('   ', true)).toBeUndefined();
  });

  it('counts output bytes without storing the output', () => {
    const record = toolRecord(
      meta,
      {
        toolName: 'read',
        args: { path: '/a/b.ts' },
        result: { content: [{ type: 'text', text: 'secret body' }] },
        isError: true,
        durationMs: 12,
      },
      options,
    );

    expect(record).toMatchObject({ tool: 'read', isError: true, durationMs: 12, outputBytes: 11 });
    expect(JSON.stringify(record)).not.toContain('secret');
    expect(JSON.stringify(record)).not.toContain('b.ts');
  });

  it('records the skill directory name for a SKILL.md read', () => {
    const end = {
      toolName: 'read',
      args: { path: 'agent/skills/code/bug-fix/SKILL.md' },
      result: {},
      isError: false,
    };

    expect(skillRecord(meta, end)).toMatchObject({ type: 'skill', skill: 'bug-fix' });
    expect(skillRecord(meta, { ...end, args: { path: 'a/README.md' } })).toBeUndefined();
    expect(skillRecord(meta, { ...end, toolName: 'write' })).toBeUndefined();
  });

  it('records a subagent from a lifecycle event without prompt or result text', () => {
    const payload = {
      id: 'a1',
      type: 'implementer',
      description: 'secret task',
      status: 'completed',
      durationMs: 1200,
      result: 'text\n<result agent="x"><status>partial</status></result> secret body',
    };
    const record = subagentEventRecord(meta, payload);

    expect(record).toMatchObject({ agent: 'implementer', durationMs: 1200, status: 'partial' });
    expect(JSON.stringify(record)).not.toContain('secret');
    expect(subagentEventRecord(meta, { ...payload, result: 'plain' })?.['status']).toBe('completed');
    expect(subagentEventRecord(meta, { id: 'x' })).toBeUndefined();
  });

  it('reads the status of a result block', () => {
    expect(resultStatus(['x <result agent="a"><status>blocked</status></result>'])).toBe('blocked');
    expect(resultStatus(['no block'])).toBeUndefined();
  });

  it('maps assistant usage and ignores other messages', () => {
    const message = {
      role: 'assistant',
      model: 'm1',
      content: 'private reply',
      usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cost: { total: 0.5 } },
    };
    const record = usageRecord(meta, message);

    expect(record).toMatchObject({ model: 'm1', input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cost: 0.5 });
    expect(JSON.stringify(record)).not.toContain('private');
    expect(usageRecord(meta, { role: 'user' })).toBeUndefined();
    expect(usageRecord(meta, { ...message, usage: { input: 1 } })).toMatchObject({ cost: 0 });
  });

  it('distinguishes reported zero from unavailable costs and records message identity', () => {
    for (const value of [undefined, null, -1, Number.NaN, Infinity, '0']) {
      const record = usageRecord(meta, {
        role: 'assistant',
        provider: '',
        model: null,
        usage: { cost: { total: value } },
      });

      expect(record).toMatchObject({ provider: 'unknown', model: 'unknown', cost: 0, costReported: false });
    }

    expect(
      usageRecord(meta, { role: 'assistant', provider: 'physical', model: 'model', usage: { cost: { total: 0 } } }),
    ).toMatchObject({ provider: 'physical', model: 'model', cost: 0, costReported: true });
  });

  it('records compactions', () => {
    expect(compactionRecord(meta, 'manual', false)).toMatchObject({ reason: 'manual', ok: false });
  });

  it('cuts long ext values to 100 characters and drops non-primitive data', () => {
    const record = extRecord(meta, {
      ext: 'guard',
      name: 'decision',
      data: { ruleId: 'x'.repeat(300), n: 2, ok: true, nested: { a: 1 }, nope: undefined },
    });
    const data = record?.['data'] as Record<string, unknown>;

    expect(data['ruleId']).toHaveLength(100);
    expect(data).toMatchObject({ n: 2, ok: true });
    expect(data).not.toHaveProperty('nested');
    expect(extRecord(meta, { ext: 1 })).toBeUndefined();
    expect(extRecord(meta, 'x')).toBeUndefined();
    expect(extRecord(meta, { ext: 'a', name: 'b' })?.['data']).toStrictEqual({});
  });
});
