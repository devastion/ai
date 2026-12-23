import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  agentBin,
  agentModels,
  agentRunner,
  agentVersion,
  headlessArgs,
  parseStream,
} from './agent.ts';
import { limits } from './runner.ts';
import type { Plan } from './runner.ts';
import { stageSkills } from './stage.ts';

const fixtures = join(import.meta.dirname, 'fixtures', 'headless');
const fake = join(fixtures, 'fake-agent.ts');
const sessions = 4;
const plan: Plan = { solver: sessions, grader: 1, optimizer: 1 };
const executable = 0o755;
// The turns fixture holds 12 turn_start events.
const fixtureTurns = 12;
const turnLimit = 10;
const startupMs = 3000;
// Summed over both assistant messages in ok.jsonl.
const okCost = 0.0015 + 0.003;
const okUsage = {
  tokens: { input: 300, output: 30, cacheRead: 50, cacheWrite: 0, total: 380 },
  cost: okCost,
};

let dir: string;
let argsFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-runner-'));
  argsFile = join(dir, 'args.json');
  const wrapper = join(dir, 'agent');
  writeFileSync(wrapper, `#!/bin/sh\nexec node ${JSON.stringify(fake)} "$@"\n`);
  chmodSync(wrapper, executable);
  vi.stubEnv('AGENT_BIN', wrapper);
  vi.stubEnv('FAKE_AGENT_ARGS', argsFile);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function stream(name: string) {
  vi.stubEnv('FAKE_AGENT_STREAM', join(fixtures, `${name}.jsonl`));
}

function recorded(): { argv: Array<string>; pid: number } {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written by fake-agent.ts
  return JSON.parse(readFileSync(argsFile, 'utf8')) as {
    argv: Array<string>;
    pid: number;
  };
}

async function run(
  name: string,
  budget: Plan = plan,
  stop = new AbortController(),
) {
  stream(name);
  const workspace = stageSkills([]);
  try {
    const runPrompt = agentRunner(workspace, 'test/model', stop.signal, budget);
    return await runPrompt('solver', 'question', { cwd: dir });
  } finally {
    workspace.close();
  }
}

async function* lines(...values: Array<string>) {
  yield* values;
}

describe('headlessArgs', () => {
  test('locks the run down and keeps paths with spaces as one argument', () => {
    expect(
      headlessArgs(
        'anthropic/claude-sonnet-5-5',
        'Do the task',
        {
          cwd: '/w',
          skills: ['/w/skills/my skill/SKILL.md'],
          files: ['/w/skills/my skill/SKILL.md', '/w/a b.md'],
          instruction: 'Be brief',
        },
        '/agent dir',
      ),
    ).toEqual([
      '--print',
      '--mode',
      'json',
      '--no-session',
      '--no-bundled',
      '--no-extensions',
      '--no-skills',
      '--no-prompt-templates',
      '--no-context-files',
      '--no-themes',
      '--agent-dir',
      '/agent dir',
      '--model',
      'anthropic/claude-sonnet-5-5',
      '--thinking',
      'off',
      '--skill',
      '/w/skills/my skill/SKILL.md',
      '--tools',
      'read',
      '--read-allow',
      '/w/skills/my skill/SKILL.md',
      '--read-allow',
      '/w/a b.md',
      '--append-system-prompt',
      'Be brief',
      'Do the task',
    ]);
  });

  test.each([
    ['without files', { cwd: '/w' }],
    ['with an empty file list', { cwd: '/w', files: [] }],
  ])('turns tools off %s', (_label, input) => {
    const args = headlessArgs('p/m', 'q', input, '/a');
    expect(args).toContain('--no-tools');
    expect(args).not.toContain('--tools');
    expect(args).not.toContain('--read-allow');
  });
});

describe('parseStream', () => {
  test('calls onLimit once when turns pass the limit', async () => {
    const onLimit = vi.fn();
    const turns = Array.from(
      { length: fixtureTurns },
      () => '{"type":"turn_start"}',
    );
    const result = await parseStream(lines(...turns), turnLimit, onLimit, '/w');
    expect(onLimit).toHaveBeenCalledOnce();
    expect(result.turnLimit).toBe(true);
  });
});

describe('agentRunner', () => {
  test('maps a completed stream to an ok outcome with reads and usage', async () => {
    const outcome = await run('ok');
    expect(outcome).toMatchObject({
      status: 'ok',
      answer: 'The answer is 42.',
      reads: [join(dir, 'skills/demo/SKILL.md')],
      tokens: okUsage.tokens,
    });
    expect(outcome.cost).toBeCloseTo(okUsage.cost);
    expect(recorded().argv.at(-1)).toBe('question');
  });

  test('skips non-JSON lines', async () => {
    const { durationMs: _ignored, ...noisy } = await run('noise');
    const { durationMs: _also, ...clean } = await run('ok');
    expect(noisy).toEqual(clean);
  });

  test('reports the output token limit', async () => {
    expect(await run('length')).toMatchObject({
      status: 'error',
      error: 'Model output token limit reached',
    });
  });

  test('reports a failed run with the last stderr line', async () => {
    vi.stubEnv('FAKE_AGENT_EXIT', '1');
    vi.stubEnv('FAKE_AGENT_STDERR', 'No API key found for test');
    const outcome = await run('error');
    expect(outcome.status).toBe('error');
    expect(outcome.status === 'error' && outcome.error).toContain(
      'No API key found for test',
    );
  });

  test('stops a run that passes the turn limit', async () => {
    vi.stubEnv('FAKE_AGENT_SLEEP_MS', '5000');
    expect(limits.solverTurns).toBeLessThan(fixtureTurns);
    expect(await run('turns')).toMatchObject({
      status: 'error',
      error: 'Eval turn limit reached',
    });
  });

  test('kills the child when stopped', async () => {
    vi.stubEnv('FAKE_AGENT_SLEEP_MS', '5000');
    const stop = new AbortController();
    const pending = run('ok', plan, stop);
    await vi.waitFor(() => recorded(), { timeout: startupMs });
    stop.abort();
    expect(await pending).toMatchObject({
      status: 'cancelled',
      error: 'Interrupted',
    });
    const { pid } = recorded();
    expect(() => process.kill(pid, 0)).toThrow();
  });

  test('refuses runs past the session budget', async () => {
    await expect(
      run('ok', { solver: 0, grader: 0, optimizer: 0 }),
    ).rejects.toThrow('Exceeded solver session budget');
  });
});

describe('agentVersion', () => {
  test('returns the version line', async () => {
    expect(await agentVersion(agentBin())).toBe('0.1.0-fake');
  });

  test('names AGENT_BIN when the binary is missing', async () => {
    vi.stubEnv('AGENT_BIN', '/nonexistent/agent');
    await expect(agentVersion(agentBin())).rejects.toThrow(
      'agent CLI not found. Install it or set AGENT_BIN.',
    );
  });
});

describe('agentModels', () => {
  test('lists provider and model ids from --list-models', async () => {
    vi.stubEnv('FAKE_AGENT_STREAM', join(fixtures, 'models.txt'));
    expect(await agentModels(agentBin())).toEqual([
      { provider: 'anthropic', id: 'claude-sonnet-5-5' },
      { provider: 'openai', id: 'gpt-5.5' },
    ]);
    const { argv } = recorded();
    expect(argv).toContain('--list-models');
    expect(argv).toContain('--no-bundled');
  });

  test('returns no models when none are available', async () => {
    vi.stubEnv('FAKE_AGENT_STREAM', join(fixtures, 'no-models.txt'));
    expect(await agentModels(agentBin())).toEqual([]);
  });
});
