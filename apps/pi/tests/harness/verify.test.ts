import { describe, expect, it } from 'vitest';

import { checks } from '../../lib/criteria.ts';
import {
  collectRuns,
  evidenceNotes,
  failureReport,
  runMarkers,
} from '../../lib/verify.ts';

const list = checks(
  '## Acceptance criteria\n- AC-1: a\n- AC-2: b\n## Checks\n- AC-1: `pnpm test`\n- AC-2: `pnpm lint`',
);

function bash(id: string, command: string) {
  return {
    role: 'assistant',
    content: [
      { type: 'text', text: 'checking' },
      { type: 'toolCall', id, name: 'bash', arguments: { command } },
    ],
  };
}

function result(id: string, text: string, isError: boolean) {
  return {
    role: 'toolResult',
    toolCallId: id,
    toolName: 'bash',
    isError,
    content: [{ type: 'text', text }],
  };
}

describe('check runs', () => {
  it('parses checks by criterion number', () => {
    expect(list).toEqual([
      { n: 1, command: 'pnpm test' },
      { n: 2, command: 'pnpm lint' },
    ]);
  });

  it('takes exit codes from pi tool results, not from model text', () => {
    const runs = collectRuns(
      [
        bash('a', 'pnpm test'),
        result('a', 'ok', false),
        bash('b', 'pnpm lint'),
        result('b', 'bad\nCommand exited with code 2', true),
      ],
      list,
    );
    expect(runs.map((run) => [run.n, run.exitCode])).toEqual([
      [1, 0],
      [2, 2],
    ]);
    expect(runMarkers(runs).map((item) => item.result)).toEqual([
      'PASS',
      'FAIL',
    ]);
  });

  it('ignores bash calls that match no listed check', () => {
    const runs = collectRuns(
      [bash('a', 'echo hi'), result('a', 'hi', false)],
      list,
    );
    expect(runs).toEqual([]);
  });

  it('reports an error without an exit code as failed', () => {
    const runs = collectRuns(
      [bash('a', 'pnpm test'), result('a', 'timed out', true)],
      list,
    );
    expect(runs[0]?.exitCode).toBeUndefined();
    expect(runMarkers(runs)[0]?.result).toBe('FAIL');
  });

  it('compacts failures and records the command and exit code in notes', () => {
    const runs = collectRuns(
      [bash('a', 'pnpm test'), result('a', 'Command exited with code 1', true)],
      list,
    );
    expect(failureReport(runs, 1)).toContain('AC-1 `pnpm test` exited 1');
    expect(evidenceNotes(runs, 'abcdef1234567890')).toContain(
      'AC-1 `pnpm test` exit 1',
    );
  });
});
