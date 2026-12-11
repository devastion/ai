import { describe, expect, it } from 'vite-plus/test';
import {
  OBJECTIVE_MAX_CHARS,
  addTokens,
  atBoundary,
  continuationPrompt,
  finish,
  fingerprint,
  onAbort,
  onUserMessage,
  parseStart,
  startGoal,
  statusText,
} from '../src/state.ts';
import type { Boundary, Goal, Limits } from '../src/state.ts';

const LIMITS: Limits = { maxAutoTurns: 25, noProgressTurns: 3 };

function reply(text: string, usedTools = false): Boundary {
  return {
    outcome: 'completed',
    pending: false,
    toolsActive: true,
    reply: { text, usedTools },
  };
}

function activeGoal(overrides: Partial<Goal> = {}): Goal {
  return { ...startGoal('fix the tests', 'g1'), ...overrides };
}

describe('startGoal', () => {
  it('starts an active goal with zeroed counters', () => {
    expect(startGoal('fix the tests', 'g1')).toEqual({
      id: 'g1',
      objective: 'fix the tests',
      status: 'active',
      tokensUsed: 0,
      autoTurns: 0,
      noProgress: 0,
    });
  });

  it('keeps the token budget when given', () => {
    expect(startGoal('ship it', 'g2', 1000).tokenBudget).toBe(1000);
  });
});

describe('parseStart', () => {
  it('reads the token budget and the objective', () => {
    expect(parseStart('--tokens 1.5m ship it')).toEqual({
      objective: 'ship it',
      tokenBudget: 1_500_000,
    });
  });

  it('reads thousands and plain numbers', () => {
    expect(parseStart('--tokens 200k fix')).toEqual({
      objective: 'fix',
      tokenBudget: 200_000,
    });
    expect(parseStart('--tokens 5000 fix')).toEqual({
      objective: 'fix',
      tokenBudget: 5000,
    });
  });

  it('takes the objective without a budget', () => {
    expect(parseStart('  fix the tests  ')).toEqual({
      objective: 'fix the tests',
    });
  });

  it('rejects an empty objective', () => {
    expect(parseStart('   ')).toEqual({
      error: 'Give the goal an objective: /goal <objective>.',
    });
    expect(parseStart('--tokens 1k')).toHaveProperty('error');
  });

  it('rejects a budget that is not a positive number', () => {
    expect(parseStart('--tokens lots fix')).toHaveProperty('error');
    expect(parseStart('--tokens 0 fix')).toHaveProperty('error');
    expect(parseStart('--tokens fix')).toHaveProperty('error');
  });

  it('rejects an objective longer than the limit, pointing to a file', () => {
    const result = parseStart('x'.repeat(OBJECTIVE_MAX_CHARS + 1));
    expect(result).toHaveProperty('error');
    expect(result).toEqual({ error: expect.stringContaining('file') });
  });

  it('accepts an objective at the limit', () => {
    expect(parseStart('x'.repeat(OBJECTIVE_MAX_CHARS))).toEqual({
      objective: 'x'.repeat(OBJECTIVE_MAX_CHARS),
    });
  });
});

describe('atBoundary', () => {
  it('continues a completed run with a tool-free reply', () => {
    const result = atBoundary(activeGoal(), reply('Working.'), LIMITS);
    expect(result.continue).toBe(true);
    expect(result.goal.autoTurns).toBe(1);
    expect(result.goal.status).toBe('active');
  });

  it('does not continue, and keeps the state, while messages are pending', () => {
    const goal = activeGoal({ autoTurns: 2 });
    const result = atBoundary(
      goal,
      { ...reply('Working.'), pending: true },
      LIMITS,
    );
    expect(result).toEqual({ goal, continue: false });
  });

  it('does not continue, and keeps the state, when the tools are narrowed', () => {
    const goal = activeGoal({ autoTurns: 2 });
    const result = atBoundary(
      goal,
      { ...reply('Working.'), toolsActive: false },
      LIMITS,
    );
    expect(result).toEqual({ goal, continue: false });
  });

  it('does not continue when the run was aborted', () => {
    const goal = activeGoal();
    const result = atBoundary(
      goal,
      { ...reply('Working.'), outcome: 'aborted' },
      LIMITS,
    );
    expect(result).toEqual({ goal, continue: false });
  });

  it('does nothing when no goal is active', () => {
    const goal = activeGoal({ status: 'paused' });
    expect(atBoundary(goal, reply('Working.'), LIMITS)).toEqual({
      goal,
      continue: false,
    });
  });

  it('pauses with the error in the notice when the run errored', () => {
    const result = atBoundary(
      activeGoal(),
      { ...reply(''), outcome: 'error', error: 'rate limited' },
      LIMITS,
    );
    expect(result.continue).toBe(false);
    expect(result.goal.status).toBe('paused');
    expect(result.notice).toContain('rate limited');
  });

  it('marks the goal limited once the token budget is reached', () => {
    const result = atBoundary(
      activeGoal({ tokenBudget: 1000, tokensUsed: 1001 }),
      reply('Working.'),
      LIMITS,
    );
    expect(result.continue).toBe(false);
    expect(result.goal.status).toBe('limited');
    expect(result.notice).toBeDefined();
  });

  it('pauses on the fourth identical tool-free reply', () => {
    let goal = activeGoal();
    const continued: Array<boolean> = [];
    for (let i = 0; i < 4; i++) {
      const result = atBoundary(goal, reply('Thinking.'), LIMITS);
      continued.push(result.continue);
      goal = result.goal;
    }
    expect(continued).toEqual([true, true, true, false]);
    expect(goal.status).toBe('paused');
  });

  it('compares replies after normalising them', () => {
    let goal = activeGoal();
    const texts = ['Thinking.', '  thinking.  ', 'THINKING.', 'Thinking.'];
    for (const text of texts) {
      goal = atBoundary(goal, reply(text), LIMITS).goal;
    }
    expect(goal.status).toBe('paused');
  });

  it('resets the repeat count when a reply differs', () => {
    let goal = activeGoal();
    for (const text of ['Thinking.', 'Thinking.', 'Thinking.', 'Other.']) {
      goal = atBoundary(goal, reply(text), LIMITS).goal;
    }
    expect(goal.status).toBe('active');
    expect(goal.noProgress).toBe(0);
  });

  it('does not count a reply that used tools as a repeat', () => {
    let goal = activeGoal();
    for (const text of ['Thinking.', 'Thinking.', 'Thinking.']) {
      goal = atBoundary(goal, reply(text), LIMITS).goal;
    }
    goal = atBoundary(goal, reply('Thinking.', true), LIMITS).goal;
    goal = atBoundary(goal, reply('Thinking.'), LIMITS).goal;
    expect(goal.status).toBe('active');
  });

  it('pauses after maxAutoTurns continuations', () => {
    const limits = { ...LIMITS, maxAutoTurns: 2 };
    let goal = activeGoal();
    const continued: Array<boolean> = [];
    for (const text of ['One.', 'Two.', 'Three.']) {
      const result = atBoundary(goal, reply(text), limits);
      continued.push(result.continue);
      goal = result.goal;
    }
    expect(continued).toEqual([true, true, false]);
    expect(goal.status).toBe('paused');
    expect(goal.autoTurns).toBe(2);
    expect(atBoundary(goal, reply('Four.'), limits).continue).toBe(false);
  });
});

describe('onUserMessage', () => {
  it('resets the automatic-turn and no-progress counters', () => {
    const goal = activeGoal({ autoTurns: 7, noProgress: 2 });
    expect(onUserMessage(goal)).toMatchObject({
      status: 'active',
      autoTurns: 0,
      noProgress: 0,
    });
  });

  it('leaves a finished goal unchanged', () => {
    const goal = activeGoal({ status: 'complete', autoTurns: 7 });
    expect(onUserMessage(goal)).toBe(goal);
  });
});

describe('onAbort', () => {
  it('pauses an active goal', () => {
    expect(onAbort(activeGoal()).status).toBe('paused');
  });

  it('leaves a finished goal unchanged', () => {
    const goal = activeGoal({ status: 'blocked' });
    expect(onAbort(goal)).toBe(goal);
  });
});

describe('finish', () => {
  it('ends an active goal with its note', () => {
    expect(finish(activeGoal(), 'complete', 'All done')).toMatchObject({
      status: 'complete',
      note: 'All done',
    });
    expect(finish(activeGoal(), 'blocked', 'Needs a key')).toMatchObject({
      status: 'blocked',
      note: 'Needs a key',
    });
  });

  it('returns a non-active goal unchanged', () => {
    const goal = activeGoal({ status: 'paused' });
    expect(finish(goal, 'complete', 'All done')).toBe(goal);
  });
});

describe('addTokens', () => {
  it('adds to the tokens used', () => {
    expect(addTokens(activeGoal({ tokensUsed: 40 }), 1000).tokensUsed).toBe(
      1040,
    );
  });
});

describe('fingerprint', () => {
  it('ignores case, whitespace and Unicode form', () => {
    expect(fingerprint('Ｔｈｉｎｋｉｎｇ.\n  Still   here')).toBe(
      fingerprint('thinking. still here'),
    );
  });

  it('tells different texts apart', () => {
    expect(fingerprint('Thinking.')).not.toBe(fingerprint('Thinking'));
  });
});

describe('continuationPrompt', () => {
  it('names the objective, the counters and both finishing tools', () => {
    const prompt = continuationPrompt(
      activeGoal({ autoTurns: 3, tokensUsed: 41_000, tokenBudget: 200_000 }),
      LIMITS,
    );
    expect(prompt).toContain('fix the tests');
    expect(prompt).toContain('3 of 25');
    expect(prompt).toContain('goal_complete');
    expect(prompt).toContain('goal_blocked');
  });
});

describe('statusText', () => {
  it('shows turns and tokens against the budget', () => {
    const goal = activeGoal({
      autoTurns: 3,
      tokensUsed: 41_000,
      tokenBudget: 200_000,
    });
    expect(statusText(goal, LIMITS)).toBe(
      'goal · 3/25 turns · 41k/200k tokens',
    );
  });

  it('shows tokens alone without a budget', () => {
    const goal = activeGoal({ autoTurns: 1, tokensUsed: 500 });
    expect(statusText(goal, LIMITS)).toBe('goal · 1/25 turns · 500 tokens');
  });

  it('shows a paused goal', () => {
    expect(statusText(activeGoal({ status: 'paused' }), LIMITS)).toBe(
      'goal paused',
    );
  });

  it('shows nothing when no goal is active or the goal ended', () => {
    expect(statusText(undefined, LIMITS)).toBeUndefined();
    expect(
      statusText(activeGoal({ status: 'complete' }), LIMITS),
    ).toBeUndefined();
  });
});
