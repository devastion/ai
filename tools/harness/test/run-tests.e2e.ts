// The run_tests tool in the built binary. A stand-in runner writes a recorded vitest JSON report (one failing test, one
// passing), so the case needs no vitest install; the real report formats are covered by packages/tools/tests.
import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  arr,
  createSandbox,
  parseObject,
  startMockModel,
  str,
} from '../src/index.ts';
import type { MockModel, Sandbox, Turn } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const FAKE_VITEST = `// Writes a vitest JSON report with one failing test to the --outputFile argument and records its argv.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const outputFile = process.argv.find((a) => a.startsWith('--outputFile='))?.slice('--outputFile='.length);
writeFileSync('argv.json', JSON.stringify({ argv: process.argv.slice(2) }));
const file = join(process.cwd(), 'tests/math.test.ts');
writeFileSync(outputFile, JSON.stringify({
  numPassedTests: 1,
  numFailedTests: 1,
  numPendingTests: 0,
  numTodoTests: 0,
  testResults: [{
    name: file,
    status: 'failed',
    message: '',
    assertionResults: [
      { fullName: 'math adds', title: 'adds', status: 'failed', failureMessages: ['AssertionError: expected -1 to be 3\\n    at ' + file + ':4:40'], location: { line: 4, column: 3 } },
      { fullName: 'math adds zero', title: 'adds zero', status: 'passed', failureMessages: [] },
    ],
  }],
}));
process.exit(1);
`;

async function run(turns: ReadonlyArray<Turn>): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write('package.json', '{"devDependencies":{"vitest":"*"}}\n');
  await sandbox.write('fake-vitest.mjs', FAKE_VITEST);
  await sandbox.write('tests/math.test.ts', 'export {};\n');
  await sandbox.extensionsJson({
    tools: {
      run_tests: {
        runner: 'vitest',
        commands: { vitest: ['node', 'fake-vitest.mjs'] },
      },
    },
  });
  const result = await sandbox.print('go', {
    env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
  });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().map((r) => r.text);
}

async function recordedArgv(): Promise<Array<string | undefined>> {
  const recorded = parseObject((await sandbox?.read('argv.json')) ?? '{}');
  return arr(recorded.argv).map(str);
}

describe('run_tests tool (binary, print mode)', () => {
  it('is offered to the model', async () => {
    await run([{ text: 'Done.' }]);
    expect(model?.requests[0]?.tools).toContain('run_tests');
  });

  it('returns exactly the failing test of the given file', async () => {
    const results = await run([
      {
        toolCalls: [
          {
            name: 'run_tests',
            arguments: { paths: ['tests/math.test.ts'] },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    expect(results[0]).toBe(
      [
        'run_tests: 1 failed, 1 passed, 0 skipped (2 tests in 1 file; vitest run on tests/math.test.ts)',
        'FAIL tests/math.test.ts:4:40 math adds',
        '  AssertionError: expected -1 to be 3',
      ].join('\n'),
    );
    const argv = await recordedArgv();
    expect(argv.slice(0, 1)).toEqual(['run']);
    expect(argv.at(-1)).toBe('tests/math.test.ts');
  });

  it('runs the tests related to the files the agent changed when called without arguments', async () => {
    const results = await run([
      {
        toolCalls: [
          {
            name: 'write',
            arguments: {
              path: 'src/math.ts',
              content: 'export const n = 1;\n',
            },
          },
        ],
      },
      { toolCalls: [{ name: 'run_tests', arguments: {} }] },
      { text: 'Done.' },
    ]);
    expect(results[1]).toContain('run_tests: 1 failed, 1 passed');
    const argv = await recordedArgv();
    expect(argv.slice(0, 2)).toEqual(['related', '--run']);
    expect(argv.at(-1)).toBe('src/math.ts');
  });
});
