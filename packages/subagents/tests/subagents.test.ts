import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createEventBus } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ToolExecutionEndEvent,
} from '@earendil-works/pi-coding-agent';
import { childTools } from '../src/child-tools.ts';
import { loadDefinitions } from '../src/definitions.ts';
import type { SubagentDefinition } from '../src/definitions.ts';
import { resolveModel, usableAliases } from '../src/models.ts';
import { itemText, MAX_OUTPUT_LINES } from '../src/result.ts';
import { childArgs, runAll } from '../src/run.ts';
import { childEnv, DEFINITION_VARIABLE } from '../src/spawn.ts';
import { trackToolSpans } from '../src/trace-context.ts';
import type {
  ChildExit,
  ChildInvocation,
  Job,
  RunContext,
  Spawner,
} from '../src/run.ts';

const dirs: Array<string> = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'subagents-'));
  dirs.push(dir);
  return dir;
}

function definitionFile(
  dir: string,
  file: string,
  fields: { name: string; description: string; prompt: string; tools?: string },
): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, file);
  const tools = fields.tools === undefined ? '' : `tools: ${fields.tools}\n`;
  writeFileSync(
    path,
    `---\nname: ${fields.name}\ndescription: ${fields.description}\n${tools}---\n${fields.prompt}\n`,
  );
  return path;
}

describe('definition loading', () => {
  it('lets a user definition override a bundled one and a project definition override both', () => {
    const root = tempDir();
    const bundled = [
      definitionFile(join(root, 'bundled'), 'scout.md', {
        name: 'scout',
        description: 'bundled scout',
        prompt: 'bundled prompt',
      }),
      definitionFile(join(root, 'bundled'), 'reviewer.md', {
        name: 'reviewer',
        description: 'bundled reviewer',
        prompt: 'bundled prompt',
      }),
    ];
    definitionFile(join(root, 'user'), 'scout.md', {
      name: 'scout',
      description: 'user scout',
      prompt: 'user prompt',
    });
    definitionFile(join(root, 'user'), 'reviewer.md', {
      name: 'reviewer',
      description: 'user reviewer',
      prompt: 'user prompt',
    });
    definitionFile(join(root, 'project'), 'reviewer.md', {
      name: 'reviewer',
      description: 'project reviewer',
      prompt: 'project prompt',
    });
    definitionFile(join(root, 'project'), 'extra.md', {
      name: 'extra',
      description: 'project extra',
      prompt: 'extra prompt',
    });

    const definitions = loadDefinitions({
      bundled,
      userDir: join(root, 'user'),
      projectDir: join(root, 'project'),
    });

    expect(
      definitions.map((d) => [d.name, d.description, d.source]),
    ).toStrictEqual([
      ['extra', 'project extra', 'project'],
      ['reviewer', 'project reviewer', 'project'],
      ['scout', 'user scout', 'user'],
    ]);
  });

  it('ignores the project directory of an untrusted project', () => {
    const root = tempDir();
    const bundled = [
      definitionFile(join(root, 'bundled'), 'reviewer.md', {
        name: 'reviewer',
        description: 'bundled reviewer',
        prompt: 'bundled prompt',
      }),
    ];
    definitionFile(join(root, 'project'), 'reviewer.md', {
      name: 'reviewer',
      description: 'injected reviewer',
      prompt: 'injected prompt',
    });

    const definitions = loadDefinitions({
      bundled,
      userDir: join(root, 'user'),
      projectDir: undefined,
    });

    expect(definitions.map((d) => [d.name, d.source, d.prompt])).toStrictEqual([
      ['reviewer', 'bundled', 'bundled prompt'],
    ]);
  });

  it('reads the tools list as a comma-separated string or an array, and skips files without a name', () => {
    const root = tempDir();
    definitionFile(join(root, 'user'), 'a.md', {
      name: 'a',
      description: 'd',
      prompt: 'p',
      tools: 'read, grep',
    });
    definitionFile(join(root, 'user'), 'b.md', {
      name: 'b',
      description: 'd',
      prompt: 'p',
      tools: '[read, find]',
    });
    writeFileSync(join(root, 'user', 'broken.md'), 'no frontmatter at all\n');

    const definitions = loadDefinitions({
      bundled: [],
      userDir: join(root, 'user'),
      projectDir: undefined,
    });

    expect(definitions.map((d) => [d.name, d.tools])).toStrictEqual([
      ['a', ['read', 'grep']],
      ['b', ['read', 'find']],
    ]);
  });

  it('ships scout, researcher and reviewer with the tools and models of the spec', () => {
    const bundledDir = join(import.meta.dirname, '../agents');
    const definitions = loadDefinitions({
      bundled: ['scout', 'researcher', 'reviewer'].map((file) =>
        join(bundledDir, `${file}.md`),
      ),
      userDir: join(tempDir(), 'none'),
      projectDir: undefined,
    });

    expect(definitions.map((d) => [d.name, d.model, d.tools])).toStrictEqual([
      [
        'researcher',
        'fast',
        [
          'read',
          'tool_search',
          'web_enable',
          'web_search',
          'fetch_content',
          'get_search_content',
          'source_check',
        ],
      ],
      [
        'reviewer',
        'strong',
        ['read', 'grep', 'find', 'diagnostics', 'run_tests'],
      ],
      [
        'scout',
        'fast',
        ['read', 'grep', 'find', 'ls', 'outline', 'references'],
      ],
    ]);
  });
});

describe('tool set', () => {
  it('is the definition’s tools that the Agent has, minus subagent and question', () => {
    const available = ['read', 'grep', 'write', 'subagent', 'question'];

    expect(
      childTools(
        ['read', 'outline', 'subagent', 'question', 'grep'],
        available,
      ),
    ).toStrictEqual(['read', 'grep']);
  });

  it('is every tool of the Agent but the forbidden ones when the definition names none', () => {
    expect(
      childTools(undefined, ['read', 'write', 'subagent', 'question']),
    ).toStrictEqual(['read', 'write']);
  });
});

describe('child arguments', () => {
  const web = [
    'read',
    'tool_search',
    'web_enable',
    'web_search',
    'fetch_content',
    'get_search_content',
    'source_check',
  ];

  function toolsFlag(available: ReadonlyArray<string>): string | undefined {
    const args = childArgs(
      {
        definition: definition('researcher', { tools: web }),
        task: 'look up x',
      },
      { ...contextWith(answering('')), availableTools: available },
    );
    return flagValue(args, '--tools');
  }

  it('passes the web tools a definition names when the Agent has them', () => {
    expect(toolsFlag([...web, 'write'])).toBe(web.join(','));
  });

  it('drops the web tools a definition names when the Agent does not have them', () => {
    expect(toolsFlag(['read', 'tool_search', 'write'])).toBe(
      'read,tool_search',
    );
  });
});

describe('model aliases', () => {
  const aliases = { fast: 'p/small' };

  it('maps a mapped alias, passes a literal model through, and falls back to the session model', () => {
    expect(resolveModel('fast', aliases, 'p/session')).toBe('p/small');
    expect(resolveModel('other/model', aliases, 'p/session')).toBe(
      'other/model',
    );
    expect(resolveModel('strong', aliases, 'p/session')).toBe('p/session');
    expect(resolveModel(undefined, aliases, 'p/session')).toBe('p/session');
    expect(resolveModel('strong', aliases, undefined)).toBeUndefined();
  });

  it('drops an alias whose model the agent cannot use, so it falls back to the session model', () => {
    const usable = usableAliases(
      { fast: 'p/small', strong: 'q/large' },
      (model) => model === 'p/small',
    );
    expect(usable).toStrictEqual({ fast: 'p/small' });
    expect(resolveModel('strong', usable, 'p/session')).toBe('p/session');
  });
});

const exited: ChildExit = {
  code: 0,
  signal: null,
  spawnError: undefined,
  timedOut: false,
  aborted: false,
  stderr: '',
};

function definition(
  name: string,
  overrides: Partial<SubagentDefinition> = {},
): SubagentDefinition {
  return {
    name,
    description: name,
    tools: ['read', 'write', 'subagent'],
    model: 'fast',
    prompt: 'prompt',
    source: 'bundled',
    ...overrides,
  };
}

function contextWith(spawn: Spawner): RunContext {
  return {
    spawn,
    cwd: '/work',
    env: () => ({}),
    availableTools: ['read', 'write', 'subagent', 'question'],
    sessionModel: 'p/session',
    aliases: { fast: 'p/small' },
    projectTrusted: true,
    timeoutMs: 1000,
    signal: undefined,
  };
}

function answering(text: string, seen: Array<ChildInvocation> = []): Spawner {
  return async (invocation, { onEvent }) => {
    seen.push(invocation);
    await Promise.resolve();
    onEvent({
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text }],
        stopReason: 'stop',
        usage: { input: 3, output: 2, cost: { total: 0.5 } },
      },
    });
    return exited;
  };
}

function flagValue(
  args: ReadonlyArray<string>,
  flag: string,
): string | undefined {
  return args[args.indexOf(flag) + 1];
}

describe('running Subagents', () => {
  it('gives the child an explicit tool allowlist, its alias model and the task', async () => {
    const seen: Array<ChildInvocation> = [];
    const jobs: Array<Job> = [
      { definition: definition('scout'), task: 'find x' },
    ];

    const [record] = await runAll(
      jobs,
      contextWith(answering('found it', seen)),
      4,
      () => {},
    );

    const args = seen[0]?.args ?? [];
    expect(flagValue(args, '--tools')).toBe('read,write');
    expect(flagValue(args, '--exclude-tools')).toBe('subagent,question');
    expect(flagValue(args, '--model')).toBe('p/small');
    expect(args.at(-1)).toBe('Task: find x');
    expect(record).toMatchObject({
      status: 'completed',
      output: 'found it',
      usage: { input: 3, output: 2, cost: 0.5, turns: 1 },
    });
  });

  it('never runs more Subagents at once than maxParallel and returns every result in order', async () => {
    let running = 0;
    let peak = 0;
    const spawn: Spawner = async (invocation, options) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5);
      });
      running -= 1;
      return answering(String(invocation.args.at(-1)))(invocation, options);
    };
    const jobs = ['a', 'b', 'c', 'd', 'e'].map((task) => ({
      definition: definition('scout'),
      task,
    }));

    const records = await runAll(jobs, contextWith(spawn), 2, () => {});

    expect(peak).toBe(2);
    expect(records.map((r) => r.output)).toStrictEqual([
      'Task: a',
      'Task: b',
      'Task: c',
      'Task: d',
      'Task: e',
    ]);
  });

  it('reports a crash, a timeout and a model error as error items with their message', async () => {
    const outcomes: Array<[ChildExit, string]> = [
      [{ ...exited, code: 1, stderr: 'boom' }, 'exited with code 1'],
      [{ ...exited, code: null, timedOut: true }, 'timed out after 1 seconds'],
    ];
    for (const [exit, message] of outcomes) {
      const [record] = await runAll(
        [{ definition: definition('scout'), task: 'go' }],
        contextWith(() => Promise.resolve(exit)),
        1,
        () => {},
      );
      expect(record?.status).toBe('failed');
      expect(itemText(record)).toContain(`[scout] go\nERROR: The Subagent`);
      expect(itemText(record)).toContain(message);
    }

    const modelError: Spawner = (_invocation, { onEvent }) => {
      onEvent({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [],
          stopReason: 'error',
          errorMessage: 'rate limited',
        },
      });
      return Promise.resolve(exited);
    };
    const [record] = await runAll(
      [{ definition: definition('scout'), task: 'go' }],
      contextWith(modelError),
      1,
      () => {},
    );
    expect(itemText(record)).toContain('rate limited');
  });

  it('truncates long output with a marker that gives the counts', async () => {
    const long = Array.from(
      { length: MAX_OUTPUT_LINES + 50 },
      (_, i) => `line ${i}`,
    ).join('\n');

    const [record] = await runAll(
      [{ definition: definition('scout'), task: 'go' }],
      contextWith(answering(long)),
      1,
      () => {},
    );

    const text = itemText(record);
    expect(text).toContain(`line ${MAX_OUTPUT_LINES - 1}`);
    expect(text).not.toContain(`line ${MAX_OUTPUT_LINES}\n`);
    expect(text).toContain(
      `[Output truncated: kept the first ${MAX_OUTPUT_LINES} of ${MAX_OUTPUT_LINES + 50} lines`,
    );
  });
});

const TRACEPARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

function toolSpanSession() {
  const events = createEventBus();
  const toolEndHandlers: Array<(event: ToolExecutionEndEvent) => void> = [];
  const fake = {
    events,
    on: (event: string, handler: (event: ToolExecutionEndEvent) => void) => {
      if (event === 'tool_execution_end') {
        toolEndHandlers.push(handler);
      }
      return () => {};
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  const traceparentFor = trackToolSpans(fake as unknown as ExtensionAPI);
  return {
    traceparentFor,
    publish: (toolCallId: string, traceparent: string) => {
      events.emit('telemetry:tool-span', { toolCallId, traceparent });
    },
    endTool: (toolCallId: string) => {
      for (const handler of toolEndHandlers) {
        handler({
          type: 'tool_execution_end',
          toolCallId,
          toolName: 'subagent',
          result: undefined,
          isError: false,
        });
      }
    },
  };
}

async function childEnvs(
  parent: Record<string, string>,
  traceparent: string | undefined,
  tasks: ReadonlyArray<string>,
  definitions: ReadonlyArray<string> = tasks.map(() => 'scout'),
): Promise<Array<Record<string, string>>> {
  const seen: Array<ChildInvocation> = [];
  await runAll(
    tasks.map((task, index) => ({
      definition: definition(definitions[index] ?? 'scout'),
      task,
    })),
    {
      ...contextWith(answering('done', seen)),
      env: (name) => childEnv(parent, traceparent, name),
    },
    4,
    () => {},
  );
  return seen.map((invocation) => invocation.env);
}

describe('trace context of a child', () => {
  it('sets TRACEPARENT to the traceparent published for the tool call, for one child and for parallel children', async () => {
    const session = toolSpanSession();
    session.publish('call-1', TRACEPARENT);

    const traceparent = session.traceparentFor('call-1');
    const single = await childEnvs({ PATH: '/bin' }, traceparent, ['a']);
    const parallel = await childEnvs({ PATH: '/bin' }, traceparent, [
      'a',
      'b',
      'c',
    ]);

    expect(single.map((env) => env.TRACEPARENT)).toStrictEqual([TRACEPARENT]);
    expect(parallel.map((env) => env.TRACEPARENT)).toStrictEqual([
      TRACEPARENT,
      TRACEPARENT,
      TRACEPARENT,
    ]);
  });

  it('gives the child neither TRACEPARENT nor TRACESTATE when no traceparent was published, even when the parent has them', async () => {
    const session = toolSpanSession();
    session.publish('call-1', TRACEPARENT);

    const [env] = await childEnvs(
      {
        PATH: '/bin',
        TRACEPARENT: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
        TRACESTATE: 'vendor=value',
      },
      session.traceparentFor('call-2'),
      ['a'],
    );

    expect(env).toStrictEqual({ PATH: '/bin', [DEFINITION_VARIABLE]: 'scout' });
  });

  it('gives the child the new TRACEPARENT and no TRACESTATE when the parent has TRACESTATE', async () => {
    const session = toolSpanSession();
    session.publish('call-1', TRACEPARENT);

    const [env] = await childEnvs(
      { PATH: '/bin', TRACESTATE: 'vendor=value' },
      session.traceparentFor('call-1'),
      ['a'],
    );

    expect(env).toStrictEqual({
      PATH: '/bin',
      TRACEPARENT,
      [DEFINITION_VARIABLE]: 'scout',
    });
  });

  it('names each child’s definition in its environment and replaces the one it inherited', async () => {
    const envs = await childEnvs(
      { PATH: '/bin', [DEFINITION_VARIABLE]: 'planner' },
      undefined,
      ['a', 'b'],
      ['scout', 'reviewer'],
    );

    expect(envs.map((env) => env[DEFINITION_VARIABLE])).toStrictEqual([
      'scout',
      'reviewer',
    ]);
  });

  it('forgets the traceparent of a tool call once that call’s execution ends', () => {
    const session = toolSpanSession();
    session.publish('call-1', TRACEPARENT);
    session.publish('call-2', TRACEPARENT);

    session.endTool('call-1');

    expect(session.traceparentFor('call-1')).toBeUndefined();
    expect(session.traceparentFor('call-2')).toBe(TRACEPARENT);
  });
});
