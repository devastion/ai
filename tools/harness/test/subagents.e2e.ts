// The subagent tool in the built binary. The parent and its children are the same Agent, all driven by one Mock model:
// a request that offers the `subagent` tool is the parent's, any other is a child's, and the child's task is the user
// message ("Task: <name>").
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  arr,
  createSandbox,
  isJsonObject,
  startMockModel,
  str,
} from '../src/index.ts';
import type {
  ChatRequest,
  JsonObject,
  MockModel,
  Sandbox,
  Turn,
} from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const isParent = (request: ChatRequest): boolean =>
  request.tools.includes('subagent');

const taskOf = (request: ChatRequest): string =>
  request.messages.find((m) => m.role === 'user')?.text ?? '';

const toolResultOf = (request: ChatRequest): string | undefined =>
  request.messages.findLast((m) => m.role === 'tool')?.text;

/**
 * The parent calls `subagent` with `args` once, then ends. A child runs `child(task, request)` on its first request and
 * then answers with what its tool call returned.
 */
function script(
  args: JsonObject,
  child: (task: string) => Turn,
): (request: ChatRequest) => Turn {
  return (request) => {
    if (isParent(request)) {
      return toolResultOf(request) === undefined
        ? { toolCalls: [{ name: 'subagent', arguments: args }] }
        : { text: 'Parent done.' };
    }
    const result = toolResultOf(request);
    return result === undefined
      ? child(taskOf(request))
      : { text: `Child saw: ${result}` };
  };
}

/** Runs one prompt in JSON mode; returns the content items of the parent's `subagent` result. */
async function runParent(
  turns: (request: ChatRequest) => Turn,
  setup?: (s: Sandbox) => Promise<void>,
): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await setup?.(sandbox);
  const result = await sandbox.json('go', { args: ['--approve'] });
  expect(result.code, result.stderr).toBe(0);
  const ended = result.events.find(
    (e) => e.type === 'tool_execution_end' && e.toolName === 'subagent',
  );
  const content = isJsonObject(ended?.result) ? arr(ended.result.content) : [];
  return content.map((part) =>
    isJsonObject(part) ? (str(part.text) ?? '') : '',
  );
}

const children = (): Array<ChatRequest> =>
  model?.requests.filter((r) => !isParent(r)) ?? [];

describe('subagent tool (binary, JSON mode)', () => {
  it('returns the Subagent’s final result, labelled, and offers it only its allowed tools', async () => {
    const items = await runParent(
      script({ definition: 'scout', task: 'find the entry point' }, () => ({
        text: 'It is src/main.ts.',
      })),
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toContain('[scout] find the entry point');
    expect(items[0]).toContain('It is src/main.ts.');
    const [childRequest] = children();
    expect(childRequest?.tools).toContain('read');
    expect(childRequest?.tools).not.toContain('write');
    expect(childRequest?.tools).not.toContain('bash');
    expect(childRequest?.tools).not.toContain('subagent');
    expect(childRequest?.tools).not.toContain('question');
  });

  it('cannot call a tool outside its allowlist', async () => {
    const items = await runParent(
      script({ definition: 'scout', task: 'write a file' }, () => ({
        toolCalls: [
          { name: 'write', arguments: { path: 'escaped.txt', content: 'x' } },
        ],
      })),
    );

    expect(items[0]).toContain('Child saw:');
    expect(items[0]).toMatch(/not found|not available|unknown/i);
    await expect(sandbox?.read('escaped.txt')).rejects.toThrow();
  });

  it('returns a gate "ask" inside a Subagent to the parent as a block reason', async () => {
    const items = await runParent(
      script({ definition: 'shell', task: 'remove a directory' }, () => ({
        toolCalls: [
          { name: 'bash', arguments: { command: 'mkdir d && rm -rf d' } },
        ],
      })),
      async (s) => {
        await s.write(
          join(s.configDir, 'subagents', 'shell.md'),
          '---\nname: shell\ndescription: Runs shell commands.\ntools: bash\n---\nRun the command you are given.\n',
        );
      },
    );

    expect(items[0]).toContain('Blocked by the safety gate');
    expect(items[0]).toContain('rule rm-recursive');
    expect(items[0]).toContain('no user is available');
  });

  it('runs two parallel Subagents and returns two items', async () => {
    const items = await runParent(
      script(
        {
          tasks: [
            { definition: 'scout', task: 'first question' },
            { definition: 'scout', task: 'second question' },
          ],
        },
        (task) => ({ text: `answer to ${task}` }),
      ),
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toContain('[scout] first question');
    expect(items[0]).toContain('answer to Task: first question');
    expect(items[1]).toContain('[scout] second question');
    expect(items[1]).toContain('answer to Task: second question');
    expect(children()).toHaveLength(2);
  });
});
