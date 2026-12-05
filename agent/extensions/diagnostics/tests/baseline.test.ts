import { describe, expect, it } from 'vitest';

import { newDiagnostics } from '../src/baseline.ts';
import type { Diagnostic } from '../src/diagnostic.ts';

function d(message: string, line = 1): Diagnostic {
  return { checker: 'tsc', file: 'a.ts', line, col: 1, severity: 'error', code: 'TS1', message };
}

describe('newDiagnostics', () => {
  it('compares as multisets', () => {
    const e1 = d('one');
    const e2 = d('two');

    expect(newDiagnostics([e1, e1], [e1, e1, e1, e2])).toStrictEqual([e1, e2]);
  });

  it('ignores line and column shifts', () => {
    expect(newDiagnostics([d('one', 10)], [d('one', 14)])).toStrictEqual([]);
  });
});
