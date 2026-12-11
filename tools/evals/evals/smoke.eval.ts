// The agent answers and makes one exact edit.
import { describe, expect, it } from 'vite-plus/test';
import { fileEquals } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';

describe('smoke', () => {
  it.each(runNumbers())('edits one file exactly (run %i)', async (run) => {
    const result = await runEval(
      {
        name: 'smoke',
        prompt:
          'In greeting.txt, replace "Hello" with "Hi". Change nothing else.',
        checks: [
          fileEquals('greeting.txt', 'Hi, world\n'),
          fileEquals(
            'README.md',
            '# Smoke fixture\n\nA one-file project for the smoke eval.\n',
          ),
        ],
      },
      run,
    );
    expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    expect(result.exitCode, result.stderr).toBe(0);
  });
});
