import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { expect, test, vi } from 'vitest';

import * as pi from './pi.ts';
import { promptRunner } from './runner.ts';

test('interrupting session initialization does not start a prompt and disposes the late session', async ({
  onTestFinished,
}) => {
  const workspace = pi.stageSkills([]);
  onTestFinished(workspace.close);
  const runtime = await ModelRuntime.create({
    authPath: join(workspace.agentDir, 'auth.json'),
    modelsPath: null,
    modelsStorePath: join(workspace.agentDir, 'models-cache.json'),
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  const model = runtime.getPhysicalModel('openai', 'gpt-4o');
  if (!model) {
    throw new Error('Missing built-in model metadata');
  }
  const input = { cwd: workspace.cwd };
  const late = await pi.isolatedSession(workspace, runtime, model, input);
  const dispose = vi.spyOn(late.session, 'dispose');
  const prompt = vi
    .spyOn(late.session, 'prompt')
    .mockRejectedValue(new Error('unexpected prompt'));
  const barrier = Promise.withResolvers<typeof late>();
  const init = vi
    .spyOn(pi, 'isolatedSession')
    .mockReturnValueOnce(barrier.promise);
  const controller = new AbortController();
  const run = promptRunner(workspace, runtime, model, controller.signal, {
    solver: 1,
    grader: 0,
    optimizer: 0,
  });
  const result = run('solver', 'test', input);
  expect(init).toHaveBeenCalledOnce();
  controller.abort();
  await expect(result).resolves.toMatchObject({ status: 'cancelled' });
  barrier.resolve(late);
  await setImmediate();
  expect(prompt).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledOnce();
});
