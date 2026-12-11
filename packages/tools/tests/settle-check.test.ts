import { describe, expect, it } from 'vite-plus/test';
import { createSettleCheck } from '../src/settle-check/controller.ts';
import type { CheckOutcome } from '../src/settle-check/controller.ts';

function fakeCheck(outcomes: Array<Partial<CheckOutcome>>) {
  const calls: Array<ReadonlyArray<string>> = [];
  const check = (files: ReadonlyArray<string>): Promise<CheckOutcome> => {
    calls.push(files);
    return Promise.resolve({
      errors: 0,
      report: '',
      missing: [],
      cancelled: false,
      ...outcomes[calls.length - 1],
    });
  };
  return { calls, check };
}

describe('settle check', () => {
  it('runs no check when the run changed no file', async () => {
    const fake = fakeCheck([]);
    const settle = createSettleCheck({
      maxAttempts: () => 3,
      check: fake.check,
    });
    settle.promptStarted();
    const { decision } = await settle.beforeSettle(undefined);
    expect(decision).toEqual({ kind: 'settle' });
    expect(fake.calls).toEqual([]);
  });

  it('sends errors in a changed file back with the report', async () => {
    const fake = fakeCheck([{ errors: 1, report: 'a.ts:1:1 error TS2322' }]);
    const settle = createSettleCheck({
      maxAttempts: () => 3,
      check: fake.check,
    });
    settle.changed('/p/a.ts');
    const { decision } = await settle.beforeSettle(undefined);
    expect(decision).toMatchObject({ kind: 'continue', attempt: 1, errors: 1 });
    expect(decision.kind === 'continue' && decision.message).toContain(
      'a.ts:1:1 error TS2322',
    );
  });

  it('checks only the files changed since the last prompt', async () => {
    const fake = fakeCheck([]);
    const settle = createSettleCheck({
      maxAttempts: () => 3,
      check: fake.check,
    });
    settle.changed('/p/old.ts');
    settle.promptStarted();
    settle.changed('/p/b.ts');
    settle.changed('/p/a.ts');
    await settle.beforeSettle(undefined);
    expect(fake.calls).toEqual([['/p/a.ts', '/p/b.ts']]);
  });

  it('gives up after maxAttempts, and a new prompt starts the count again', async () => {
    const fake = fakeCheck(Array.from({ length: 4 }, () => ({ errors: 2 })));
    const settle = createSettleCheck({
      maxAttempts: () => 2,
      check: fake.check,
    });
    settle.changed('/p/a.ts');
    expect((await settle.beforeSettle(undefined)).decision.kind).toBe(
      'continue',
    );
    expect((await settle.beforeSettle(undefined)).decision).toEqual({
      kind: 'give-up',
      attempts: 2,
      errors: 2,
    });
    settle.promptStarted();
    settle.changed('/p/a.ts');
    expect((await settle.beforeSettle(undefined)).decision).toMatchObject({
      kind: 'continue',
      attempt: 1,
    });
  });

  it('does not count a cancelled check as an attempt', async () => {
    const fake = fakeCheck([{ errors: 1, cancelled: true }, { errors: 1 }]);
    const settle = createSettleCheck({
      maxAttempts: () => 3,
      check: fake.check,
    });
    settle.changed('/p/a.ts');
    expect((await settle.beforeSettle(undefined)).decision).toEqual({
      kind: 'settle',
    });
    expect((await settle.beforeSettle(undefined)).decision).toMatchObject({
      kind: 'continue',
      attempt: 1,
    });
  });
});
