import { expect, test, vi } from 'vitest';

import { agentRunner } from './agent.ts';
import { notStarted, started } from './runner.ts';
import { stageSkills } from './stage.ts';

test('a stopped run cancels new sessions without starting agent', async ({
  onTestFinished,
}) => {
  // A spawn would fail with "agent CLI not found", not a cancellation.
  vi.stubEnv('AGENT_BIN', '/nonexistent/agent');
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const workspace = stageSkills([]);
  onTestFinished(workspace.close);
  const controller = new AbortController();
  controller.abort();
  const run = agentRunner(workspace, 'test/model', controller.signal, {
    solver: 1,
    grader: 0,
    optimizer: 0,
  });
  const outcome = await run('solver', 'test', { cwd: workspace.cwd });
  expect(outcome).toEqual({
    status: 'cancelled',
    error: notStarted,
    durationMs: 0,
    reads: [],
  });
  expect(started(outcome)).toBe(false);
});
