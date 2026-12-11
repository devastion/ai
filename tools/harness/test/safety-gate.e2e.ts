// The safety gate in the built binary, driven by the mock model in print mode (no UI: "ask" blocks).
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, ToolCall } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

/** Runs one prompt whose first turn makes `call`; returns the tool result the agent sent back. */
async function callOnce(
  call: ToolCall,
  setup?: (s: Sandbox) => Promise<void>,
): Promise<string> {
  model = await startMockModel([{ toolCalls: [call] }, { text: 'Done.' }]);
  sandbox = await createSandbox({ model });
  await setup?.(sandbox);
  const result = await sandbox.print('go', { args: ['--approve'] });
  expect(result.code, result.stderr).toBe(0);
  const [toolResult] = model.toolResults();
  expect(toolResult).toBeDefined();
  return toolResult?.text ?? '';
}

describe('safety gate (binary, print mode)', () => {
  it('runs a harmless command', async () => {
    const text = await callOnce({
      name: 'bash',
      arguments: { command: 'echo harmless' },
    });
    expect(text).toContain('harmless');
  });

  it('blocks an "ask" command without a user and says how to continue', async () => {
    const text = await callOnce({
      name: 'bash',
      arguments: { command: 'mkdir d && rm -rf d' },
    });
    expect(text).toContain('Blocked by the safety gate');
    expect(text).toContain('rule rm-recursive');
    expect(text).toContain('no user is available');
  });

  it('blocks reading a secret file', async () => {
    const text = await callOnce(
      { name: 'read', arguments: { path: '.env' } },
      async (s) => {
        await s.write('.env', 'TOKEN=secret-value\n');
      },
    );
    expect(text).toContain('rule secret-files');
    expect(text).not.toContain('secret-value');
  });

  it('blocks writing into .git without a user', async () => {
    const text = await callOnce({
      name: 'write',
      arguments: { path: '.git/hooks/pre-commit', content: 'x' },
    });
    expect(text).toContain('rule git-internals');
  });

  it('applies a user rule and lets the user allow a built-in rule', async () => {
    const text = await callOnce(
      { name: 'bash', arguments: { command: 'terraform destroy; rm -r tmp' } },
      (s) =>
        s.extensionsJson({
          'safety-gate': {
            actions: { 'rm-recursive': 'allow' },
            commandRules: [
              {
                id: 'no-tf-destroy',
                pattern: '^terraform destroy',
                action: 'block',
                reason: 'destroys infrastructure',
              },
            ],
          },
        }),
    );
    expect(text).toContain('rule no-tf-destroy');
    expect(text).not.toContain('rule rm-recursive');
  });

  it('ignores a trusted project file that tries to loosen the gate', async () => {
    const text = await callOnce(
      { name: 'bash', arguments: { command: 'git push --force origin main' } },
      (s) =>
        s.extensionsJson(
          {
            'safety-gate': {
              enabled: false,
              disabledRules: ['git-push-force'],
              actions: { 'git-push-force': 'allow' },
            },
          },
          'project',
        ),
    );
    expect(text).toContain('rule git-push-force');
  });

  it('lets a trusted project file tighten the gate', async () => {
    const text = await callOnce(
      { name: 'bash', arguments: { command: 'echo ok' } },
      (s) =>
        s.extensionsJson(
          {
            'safety-gate': {
              commandRules: [
                {
                  id: 'no-echo',
                  pattern: '^echo',
                  action: 'block',
                  reason: 'test',
                },
              ],
            },
          },
          'project',
        ),
    );
    expect(text).toContain('rule no-echo');
  });
});
