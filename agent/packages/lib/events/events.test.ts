import { describe, expect, it } from 'vitest';

import {
  GUARD_SUPPORT_EVENT,
  GUARD_SUPPORT_REQUEST_EVENT,
  METRICS_EVENT,
  PLAN_MODE_APPROVED_EVENT,
  READONLY_STATUS_EVENT,
  READONLY_STATUS_REQUEST_EVENT,
  PRESET_CHANGED_EVENT,
  PRESET_REQUEST_EVENT,
  PROCESS_STATUS_EVENT,
  SSH_STATUS_EVENT,
  SSH_STATUS_REQUEST_EVENT,
  STRUCTURED_OUTPUT_RESULT_EVENT,
  TEST_RUN_RESULT_EVENT,
  emitMetric,
  parseGuardSupport,
  parsePlanApproval,
  parseReadonlyStatus,
  parseStructuredOutputResult,
} from './index.ts';

describe('event channels', () => {
  it('keeps the versioned wire names', () => {
    expect(PLAN_MODE_APPROVED_EVENT).toBe('plan-mode/approved/v1');
    expect(SSH_STATUS_EVENT).toBe('ssh/status/v1');
    expect(SSH_STATUS_REQUEST_EVENT).toBe('ssh/status/request/v1');
    expect(STRUCTURED_OUTPUT_RESULT_EVENT).toBe('structured-output/result/v1');
    expect(TEST_RUN_RESULT_EVENT).toBe('test-run/result/v1');
    expect(GUARD_SUPPORT_EVENT).toBe('guard/support/v1');
    expect(GUARD_SUPPORT_REQUEST_EVENT).toBe('guard/support/request/v1');
    expect(PROCESS_STATUS_EVENT).toBe('process/status/v1');
    expect(PRESET_CHANGED_EVENT).toBe('preset/changed/v1');
    expect(PRESET_REQUEST_EVENT).toBe('preset/request/v1');
  });
});

describe('parsePlanApproval', () => {
  it('projects steps and retains the original pending array and signal', () => {
    const pending = ['unvalidated'];
    const { signal } = new AbortController();
    const approval = parsePlanApproval({
      goal: 1,
      steps: [
        { title: 'first', files: false, verify: undefined },
        { title: 'second', verify: 'check' },
      ],
      pending,
      signal,
    });

    expect(approval?.steps).toStrictEqual([{ title: 'first' }, { title: 'second', verify: 'check' }]);
    expect(approval?.pending).toBe(pending);
    expect(approval?.signal).toBe(signal);
  });

  it('leaves step policies to the caller and ignores unusable optional fields', () => {
    expect(parsePlanApproval({ steps: [], pending: false, signal: {} })).toStrictEqual({
      steps: [],
      pending: undefined,
      signal: undefined,
    });
    expect(parsePlanApproval({ steps: [{ title: '' }] })?.steps).toStrictEqual([{ title: '' }]);
  });

  it.each([null, {}, { steps: false }, { steps: [{ title: false }] }, { steps: [{ title: 'valid' }, null] }])(
    'rejects malformed payload %j',
    (payload) => {
      expect(parsePlanApproval(payload)).toBeUndefined();
    },
  );
});

describe('parseGuardSupport', () => {
  it('reads the shell tool names and drops other entries', () => {
    expect(parseGuardSupport({ shellTools: ['process', 3] })).toStrictEqual({
      shellTools: ['process'],
    });
  });

  it('rejects payloads without a shellTools array', () => {
    expect(parseGuardSupport('nope')).toBeUndefined();
    expect(parseGuardSupport({ shellTools: 'process' })).toBeUndefined();
  });
});

describe('emitMetric', () => {
  it('emits the payload on the metrics channel', () => {
    const calls: Array<[string, unknown]> = [];
    const bus = {
      emit: (channel: string, data: unknown): void => {
        calls.push([channel, data]);
      },
    };
    emitMetric(bus, 'guard', 'decision', { ruleId: 'r' });
    emitMetric(bus, 'a', 'b');

    expect(METRICS_EVENT).toBe('metrics/event/v1');
    expect(calls).toStrictEqual([
      ['metrics/event/v1', { ext: 'guard', name: 'decision', data: { ruleId: 'r' } }],
      ['metrics/event/v1', { ext: 'a', name: 'b' }],
    ]);
  });

  it('swallows handler errors', () => {
    const throwing = {
      emit: (): void => {
        throw new Error('boom');
      },
    };

    expect(() => {
      emitMetric(throwing, 'a', 'b');
    }).not.toThrow();
  });
});

describe('parseStructuredOutputResult', () => {
  it('reads a success and a failure payload', () => {
    expect(parseStructuredOutputResult({ ok: true, schema: 'summary', value: { a: 1 } })).toStrictEqual({
      ok: true,
      schema: 'summary',
      value: { a: 1 },
    });
    expect(parseStructuredOutputResult({ ok: false, schema: 'summary', error: 'x' })).toStrictEqual({
      ok: false,
      schema: 'summary',
      error: 'x',
    });
  });

  it('rejects payloads without ok or schema', () => {
    expect(parseStructuredOutputResult('text')).toBeUndefined();
    expect(parseStructuredOutputResult({ ok: 'yes', schema: 's' })).toBeUndefined();
    expect(parseStructuredOutputResult({ ok: true })).toBeUndefined();
  });
});

describe('readonly status', () => {
  it('keeps the versioned wire names', () => {
    expect(READONLY_STATUS_EVENT).toBe('readonly/status/v1');
    expect(READONLY_STATUS_REQUEST_EVENT).toBe('readonly/status/request/v1');
  });

  it('parses a boolean active and rejects anything else', () => {
    expect(parseReadonlyStatus({ active: true })).toStrictEqual({ active: true });
    expect(parseReadonlyStatus({ active: 'yes' })).toBeUndefined();
    expect(parseReadonlyStatus('x')).toBeUndefined();
  });
});
