import { describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG, parseConfigFile, parseOverride } from '../src/config.ts';

describe('parseConfigFile', () => {
  it('reads valid keys', () => {
    expect(parseConfigFile({ maxFailures: 5, messageLines: 2, defaultTimeoutSec: 30 }, 'f').partial).toStrictEqual({
      maxFailures: 5,
      messageLines: 2,
      defaultTimeoutSec: 30,
    });
  });

  it('drops invalid keys with a warning and caps the timeout at 1800', () => {
    const parsed = parseConfigFile({ maxFailures: 0, defaultTimeoutSec: 1801, messageLines: 'x' }, 'f');

    expect(parsed.partial).toStrictEqual({});
    expect(parsed.warnings).toHaveLength(3);
    expect(DEFAULT_CONFIG.defaultTimeoutSec).toBe(600);
  });

  it('warns about a file that is not an object', () => {
    expect(parseConfigFile([], 'f').warnings).toStrictEqual(['test-run: f must contain a JSON object']);
  });
});

describe('parseOverride', () => {
  it('accepts a full override', () => {
    expect(
      parseOverride({ runner: 'jest', command: ['jest', '{report}'], cwd: 'web', env: { A_1: 'x' } }),
    ).toStrictEqual({
      kind: 'ok',
      override: { runner: 'jest', command: ['jest', '{report}'], cwd: 'web', env: { A_1: 'x' } },
    });
  });

  it('rejects an env key that is not a variable name', () => {
    expect(parseOverride({ runner: 'jest', command: ['jest'], env: { 'A-B': 'x' } })).toStrictEqual({
      kind: 'invalid',
      error: '.pi/test-run.json: env key "A-B" is not a valid variable name',
    });
  });

  it('rejects an unknown runner, an empty command and a non-string env value', () => {
    expect(parseOverride({ runner: 'mocha', command: ['m'] }).kind).toBe('invalid');
    expect(parseOverride({ runner: 'jest', command: [] }).kind).toBe('invalid');
    expect(parseOverride({ runner: 'jest', command: ['j'], env: { A: 1 } }).kind).toBe('invalid');
  });
});
