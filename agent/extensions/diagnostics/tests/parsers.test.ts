/* oxlint-disable vitest/prefer-to-be-truthy -- table-driven cases skip the shape check for parsers that return undefined; the assertion is on `=== undefined` */
import { describe, expect, it } from 'vitest';

import { PARSERS } from '../src/parsers/index.ts';
import { ESLINT_OUTPUT, GNU_OUTPUT, PYRIGHT_OUTPUT, RUFF_OUTPUT, TSC_CONTINUATION, TSC_OUTPUT } from './fixtures.ts';

describe('parsers', () => {
  it('parses a tsc line', () => {
    expect(PARSERS.tsc(TSC_OUTPUT, 'tsc')?.[0]).toStrictEqual({
      checker: 'tsc',
      file: 'a.ts',
      line: 1,
      col: 7,
      severity: 'error',
      code: 'TS2322',
      message: "Type 'string' is not assignable to type 'number'.",
    });
  });

  it('appends tsc continuation lines to one diagnostic', () => {
    const result = PARSERS.tsc(TSC_CONTINUATION, 'tsc') ?? [];
    expect(result).toHaveLength(2);
    expect(result[0]?.message).toContain('missing the following properties');
    expect(result[0]?.message).toContain('Property c is incompatible.');
    expect(result[1]?.severity).toBe('warning');
  });

  it('treats empty tsc output as clean', () => {
    expect(PARSERS.tsc('', 'tsc')).toStrictEqual([]);
  });

  it('parses ruff findings as errors', () => {
    const result = PARSERS['ruff-json'](RUFF_OUTPUT, 'ruff') ?? [];
    expect(result).toHaveLength(2);
    expect(result.every((d) => d.severity === 'error')).toBe(true);
    expect(result[1]).toMatchObject({ code: 'F401', line: 1, col: 8 });
  });

  it('adds one to pyright positions and tolerates a missing rule', () => {
    const result = PARSERS['pyright-json'](PYRIGHT_OUTPUT, 'pyright') ?? [];
    expect(result[0]).toMatchObject({ line: 5, col: 12, code: 'reportReturnType' });
    expect(result[1]).toMatchObject({ code: '', severity: 'warning' });
  });

  it('maps eslint severities', () => {
    const result = PARSERS['eslint-json'](ESLINT_OUTPUT, 'eslint') ?? [];
    expect(result.map((d) => d.severity)).toStrictEqual(['warning', 'error']);
  });

  it('parses GNU lines', () => {
    const result = PARSERS.gnu(GNU_OUTPUT, 'gcc') ?? [];
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ file: 'src/x.c', line: 10, col: 3, message: 'expected ;' });
  });

  it('returns undefined for unparseable JSON', () => {
    expect(PARSERS['ruff-json']('boom', 'ruff')).toBeUndefined();
    expect(PARSERS['pyright-json']('{}', 'pyright')).toBeUndefined();
    expect(PARSERS['eslint-json']('{"a":1}', 'eslint')).toBeUndefined();
  });
});
