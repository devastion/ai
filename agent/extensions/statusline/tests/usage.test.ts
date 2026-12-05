import { describe, expect, it } from 'vitest';

import {
  branchCost,
  branchTokens,
  branchUsage,
  cacheRate,
  contextInfo,
  projectSkillPath,
  reserveTokens,
  skillName,
  skillRoots,
  skillsRead,
} from '../src/usage.ts';
import type { EntryLike } from '../src/usage.ts';

function assistant(usage: Record<string, unknown>, content: unknown[] = []): EntryLike {
  return { type: 'message', message: { role: 'assistant', usage, content } };
}

function call(id: string, path: string): EntryLike {
  return {
    type: 'message',
    message: { role: 'assistant', content: [{ type: 'toolCall', id, name: 'read', arguments: { path } }] },
  };
}

function result(id: string, isError: boolean): EntryLike {
  return { type: 'message', message: { role: 'toolResult', toolCallId: id, toolName: 'read', isError } };
}

describe('branchUsage', () => {
  it('matches the individual readers across mixed entries and invalid numbers', () => {
    const entries: EntryLike[] = [
      { type: 'message' },
      { type: 'message', message: null },
      { type: 'compaction', message: { role: 'assistant', usage: { input: 999 } } },
      { type: 'message', message: { role: 'user', usage: { input: 999 } } },
      assistant({ input: 10, output: 2, cost: { total: 0.1 }, cacheRead: 5 }),
      assistant({ input: Infinity, output: -3, cost: { total: Number.NaN }, cacheRead: 8, cacheWrite: 2 }),
    ];

    expect(branchUsage(entries)).toStrictEqual({
      cost: branchCost(entries),
      tokens: branchTokens(entries),
      cache: cacheRate(entries),
    });
    expect(branchUsage(entries)).toStrictEqual({
      cost: 0.1,
      tokens: { input: 10, output: -1 },
      cache: { percent: 80, tone: 'success' },
    });
  });

  it('uses the last assistant even when its usage is absent', () => {
    const entries = [assistant({ input: 1, cacheRead: 9 }), { type: 'message', message: { role: 'assistant' } }];

    expect(branchUsage(entries)).toStrictEqual({
      cost: 0,
      tokens: { input: 1, output: 0 },
      cache: undefined,
    });
    expect(branchUsage([])).toStrictEqual({ cost: 0, tokens: { input: 0, output: 0 }, cache: undefined });
  });
});

describe('cacheRate', () => {
  it('is cacheRead over input + cacheRead + cacheWrite of the last reply', () => {
    const entries = [
      assistant({ input: 5, cacheRead: 5, cacheWrite: 0 }),
      assistant({ input: 1000, cacheRead: 8000, cacheWrite: 1000 }),
    ];

    expect(cacheRate(entries)).toStrictEqual({ percent: 80, tone: 'success' });
  });

  it('hides the item when the denominator is 0 or there is no reply', () => {
    expect(cacheRate([assistant({ input: 0, cacheRead: 0, cacheWrite: 0 })])).toBeUndefined();
    expect(cacheRate([])).toBeUndefined();
  });
});

describe('branchTokens', () => {
  it('sums input and output of the assistant messages and skips other entries', () => {
    const branch = [
      { type: 'message', message: { role: 'user' } },
      assistant({ input: 100, output: 20 }),
      assistant({ input: 50, output: 5 }),
      { type: 'compaction' },
    ];

    expect(branchTokens(branch)).toStrictEqual({ input: 150, output: 25 });
  });

  it('is zero for an empty branch', () => {
    expect(branchTokens([])).toStrictEqual({ input: 0, output: 0 });
  });
});

describe('branchCost', () => {
  it('sums the assistant messages of the branch that it is given', () => {
    // Two of three replies are on the current branch; the third lives on another branch and is not in the list.
    const branch = [
      { type: 'message', message: { role: 'user' } },
      assistant({ cost: { total: 0.1 } }),
      assistant({ cost: { total: 0.25 } }),
      { type: 'compaction' },
    ];

    expect(branchCost(branch)).toBeCloseTo(0.35);
  });

  it('ignores a message without usage data', () => {
    expect(branchCost([{ type: 'message', message: { role: 'assistant' } }])).toBe(0);
  });
});

describe('context and reserve', () => {
  const model = { provider: 'anthropic', id: 'opus' };

  it('prefers the model override, then the global reserve, then 16384', () => {
    const settings = {
      compaction: { reserveTokens: 20_000, modelOverrides: { 'anthropic/opus': { reserveTokens: 30_000 } } },
    };

    expect(reserveTokens(settings, model)).toBe(30_000);
    expect(reserveTokens(settings, { provider: 'x', id: 'y' })).toBe(20_000);
    expect(reserveTokens({}, model)).toBe(16_384);
  });

  it('has no reserve when compaction is disabled', () => {
    expect(reserveTokens({ compaction: { enabled: false } }, model)).toBeUndefined();
  });

  it('maps a null token count to unknown usage and drops an unknown window', () => {
    expect(contextInfo({ tokens: null, contextWindow: 200_000 }, {}, model)).toStrictEqual({
      used: undefined,
      window: 200_000,
      reserve: 16_384,
    });
    expect(contextInfo({ tokens: 5, contextWindow: 0 }, {}, model)).toBeUndefined();
    expect(contextInfo(undefined, {}, model)).toBeUndefined();
  });
});

describe('project skills', () => {
  const roots = skillRoots('/repo/packages/app', '/repo', '.pi');

  it('lists .pi/skills of the cwd and .agents/skills from the cwd up to the repo root', () => {
    expect(roots).toStrictEqual([
      '/repo/packages/app/.pi/skills',
      '/repo/packages/app/.agents/skills',
      '/repo/packages/.agents/skills',
      '/repo/.agents/skills',
    ]);
  });

  it('only checks the cwd outside a repository', () => {
    expect(skillRoots('/x/y', undefined, '.pi')).toStrictEqual(['/x/y/.pi/skills', '/x/y/.agents/skills']);
  });

  it('accepts SKILL.md files under a root, relative or absolute, and names them by directory', () => {
    const path = projectSkillPath('../../.agents/skills/harnessing-pi/SKILL.md', '/repo/packages/app', roots);

    expect(path).toBe('/repo/.agents/skills/harnessing-pi/SKILL.md');
    expect(skillName('/repo/.agents/skills/harnessing-pi/SKILL.md')).toBe('harnessing-pi');
  });

  it('rejects other files and paths outside the roots', () => {
    expect(projectSkillPath('/repo/.agents/skills/x/README.md', '/repo', roots)).toBeUndefined();
    expect(projectSkillPath('/elsewhere/skills/x/SKILL.md', '/repo', roots)).toBeUndefined();
  });

  it('collects skills from successful read results in read order, once each', () => {
    const entries = [
      call('1', '/repo/.agents/skills/b/SKILL.md'),
      result('1', false),
      call('2', '/repo/.agents/skills/a/SKILL.md'),
      result('2', true),
      call('3', '/repo/.agents/skills/b/SKILL.md'),
      result('3', false),
      call('4', '/repo/src/index.ts'),
      result('4', false),
    ];

    expect(skillsRead(entries, '/repo', ['/repo/.agents/skills'])).toStrictEqual(['/repo/.agents/skills/b/SKILL.md']);
  });
});
