// The question tool in the built binary: print mode has no user, so the model is told to proceed on its assumption.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

describe('question tool (binary, print mode)', () => {
  it('returns the no-user result', async () => {
    model = await startMockModel([
      {
        toolCalls: [
          {
            name: 'question',
            arguments: { prompt: 'Which database?', options: ['sqlite', 'pg'] },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('go');
    expect(result.code, result.stderr).toBe(0);

    expect(model.requests[0]?.tools).toContain('question');
    const [answer] = model.toolResults();
    expect(answer?.text).toContain('No user available');
    expect(answer?.text).toContain('best assumption');
  });
});
