/* oxlint-disable vitest/prefer-strict-boolean-matchers -- it contradicts prefer-to-be-truthy and prefer-to-be-falsy */
import { describe, expect, it } from 'vitest';

import { decide } from '../src/decide.ts';
import type { FileState, Input } from '../src/decide.ts';

const RECORDED_AT = new Date(2026, 0, 1, 9, 5, 7).getTime();

function input(state: FileState, tool: Input['tool'], over: Partial<Input> = {}): Input {
  return {
    tool,
    path: '/r/a.ts',
    state,
    requireReadBeforeWrite: true,
    recordedAt: RECORDED_AT,
    bashCommand: 'prettier --write a.ts',
    ...over,
  };
}

function blocked(state: FileState, tool: Input['tool'], over: Partial<Input> = {}): string | undefined {
  const decision = decide(input(state, tool, over));
  return decision.block ? decision.reason : undefined;
}

describe('decide', () => {
  it('allows an untracked edit', () => {
    expect(blocked('untracked', 'edit')).toBeUndefined();
  });

  it('blocks an untracked write when a read is required', () => {
    expect(blocked('untracked', 'write')).toBe(
      "Read /r/a.ts before overwriting it; it exists and you haven't read it in this session.",
    );
  });

  it('allows an untracked write when a read is not required', () => {
    expect(blocked('untracked', 'write', { requireReadBeforeWrite: false })).toBeUndefined();
  });

  it('allows both tools when the disk is unchanged', () => {
    expect(blocked('unchanged', 'edit')).toBeUndefined();
    expect(blocked('unchanged', 'write')).toBeUndefined();
  });

  it('allows an edit but blocks a write after the agent’s own bash', () => {
    expect(blocked('bash', 'edit')).toBeUndefined();
    expect(blocked('bash', 'write')).toBe(
      '/r/a.ts was changed by your command (`prettier --write a.ts`) after you last read it. Re-read it before overwriting.',
    );
  });

  it('cuts the command to 80 characters', () => {
    const reason = blocked('bash', 'write', { bashCommand: 'x'.repeat(200) });
    expect(reason?.includes(`\`${'x'.repeat(80)}\``)).toBeTruthy();
  });

  it('blocks edit and write after an outside change, with the time', () => {
    const message =
      '/r/a.ts changed outside this session since you last read it (at 09:05:07). Re-read it before editing; someone may have edited it.';
    expect(blocked('outside', 'edit')).toBe(message);
    expect(blocked('outside', 'write')).toBe(message);
  });
});
