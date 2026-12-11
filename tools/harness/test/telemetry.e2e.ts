import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  arr,
  createSandbox,
  isJsonObject,
  parseJsonLines,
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
let collector: Server | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  await new Promise((resolve) => {
    if (collector) {
      collector.close(resolve);
    } else {
      resolve(null);
    }
  });
  sandbox = undefined;
  model = undefined;
  collector = undefined;
});

interface Post {
  path: string;
  headers: IncomingHttpHeaders;
  body: JsonObject;
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  return typeof address === 'object' && address !== null ? address.port : 0;
}

async function startCollector(): Promise<{ url: string; posts: Array<Post> }> {
  const posts: Array<Post> = [];
  const server = createServer((req, res) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      text += chunk;
    });
    req.on('end', () => {
      const [body] = parseJsonLines(text);
      posts.push({
        path: req.url ?? '',
        headers: req.headers,
        body: body ?? {},
      });
      res.writeHead(200).end('{}');
    });
  });
  collector = server;
  const port = await listen(server);
  return { url: `http://127.0.0.1:${port}`, posts };
}

async function closedPort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => {
    server.close(resolve);
  });
  return port;
}

async function oneTurn(): Promise<Sandbox> {
  model = await startMockModel([{ text: 'Done.' }]);
  return createSandbox({ model });
}

interface Record {
  name: string;
  traceId: string;
  spanId: string;
  parentSpanId: string | undefined;
  attributes: JsonObject;
  resource: JsonObject;
}

function toRecord(line: JsonObject): Record {
  return {
    name: str(line.name) ?? '',
    traceId: str(line.traceId) ?? '',
    spanId: str(line.spanId) ?? '',
    parentSpanId: str(line.parentSpanId),
    attributes: isJsonObject(line.attributes) ? line.attributes : {},
    resource: isJsonObject(line.resource) ? line.resource : {},
  };
}

const isSubagentToolSpan = (r: Record): boolean =>
  r.name === 'execute_tool subagent';

describe('telemetry (binary, print mode)', () => {
  it('writes one session file of nested metadata records and no content', async () => {
    model = await startMockModel([
      {
        toolCalls: [
          { name: 'bash', arguments: { command: 'echo TOOL-ARG-MARKER' } },
        ],
      },
      { text: 'MODEL-OUTPUT-MARKER' },
    ]);
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('PROMPT-MARKER', {
      args: ['--approve'],
    });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('MODEL-OUTPUT-MARKER');

    const dir = join(sandbox.configDir, 'extensions', 'telemetry');
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/\.jsonl$/);
    const text = await readFile(join(dir, files[0] ?? ''), 'utf8');

    for (const marker of [
      'PROMPT-MARKER',
      'TOOL-ARG-MARKER',
      'MODEL-OUTPUT-MARKER',
    ]) {
      expect(text).not.toContain(marker);
    }

    const records = parseJsonLines(text).map(toRecord);
    const named = (prefix: string): Array<Record> =>
      records.filter((r) => r.name.startsWith(prefix));
    const [session] = named('session');
    const [run] = named('invoke_agent');
    const turns = named('turn');
    const chats = named('chat');
    const [tool] = named('execute_tool bash');

    expect(session).toBeDefined();
    expect(run?.parentSpanId).toBe(session?.spanId);
    expect(turns).toHaveLength(2);
    expect(chats).toHaveLength(2);
    for (const turn of turns) {
      expect(turn.parentSpanId).toBe(run?.spanId);
    }
    const turnIds = turns.map((t) => t.spanId);
    for (const chat of chats) {
      expect(turnIds).toContain(chat.parentSpanId);
      expect(chat.attributes['gen_ai.usage.output_tokens']).toEqual(
        expect.any(Number),
      );
      expect(chat.attributes['pi.cost.total']).toEqual(expect.any(Number));
    }
    expect(turnIds).toContain(tool?.parentSpanId);
    expect(tool?.attributes['gen_ai.tool.name']).toBe('bash');
    expect(new Set(records.map((r) => r.traceId)).size).toBe(1);
    expect(session?.resource['service.name']).toBe(sandbox.agent.name);
  });

  it('records a Subagent’s spans in the parent’s trace, under the execute_tool subagent span', async () => {
    model = await startMockModel((request: ChatRequest): Turn => {
      if (!request.tools.includes('subagent')) {
        return { text: 'Child done.' };
      }
      return request.messages.some((m) => m.role === 'tool')
        ? { text: 'Parent done.' }
        : {
            toolCalls: [
              {
                name: 'subagent',
                arguments: { definition: 'scout', task: 'look around' },
              },
            ],
          };
    });
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('go', { args: ['--approve'] });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Parent done.');

    const dir = join(sandbox.configDir, 'extensions', 'telemetry');
    const files = await readdir(dir);
    expect(files).toHaveLength(2);
    const sessions = await Promise.all(
      files.map(async (file) =>
        parseJsonLines(await readFile(join(dir, file), 'utf8')).map(toRecord),
      ),
    );
    const parent =
      sessions.find((records) => records.some(isSubagentToolSpan)) ?? [];
    const child = sessions.find((records) => records !== parent) ?? [];
    const tool = parent.find(isSubagentToolSpan);
    const childSession = child.find((r) => r.name === 'session');

    expect(tool).toBeDefined();
    expect(childSession).toBeDefined();
    expect(new Set([...parent, ...child].map((r) => r.traceId)).size).toBe(1);
    expect(childSession?.parentSpanId).toBe(tool?.spanId);
  });

  it('writes nothing when disabled', async () => {
    sandbox = await oneTurn();
    await sandbox.extensionsJson({ telemetry: { enabled: false } });
    const result = await sandbox.print('hi', { args: ['--approve'] });
    expect(result.code, result.stderr).toBe(0);
    expect(existsSync(join(sandbox.configDir, 'extensions', 'telemetry'))).toBe(
      false,
    );
  });

  it('exports spans to the OTLP endpoint with the configured headers', async () => {
    const { url, posts } = await startCollector();
    sandbox = await oneTurn();
    await sandbox.extensionsJson({
      telemetry: { otlp: { endpoint: url, headers: { 'x-token': 'secret' } } },
    });
    const result = await sandbox.print('hi', { args: ['--approve'] });
    expect(result.code, result.stderr).toBe(0);
    expect(posts.length).toBeGreaterThan(0);
    const spans = posts.flatMap((post) => {
      expect(post.headers['x-token']).toBe('secret');
      if (post.path !== '/v1/traces') {
        return [];
      }
      return arr(post.body.resourceSpans)
        .flatMap((r) => (isJsonObject(r) ? arr(r.scopeSpans) : []))
        .flatMap((s) => (isJsonObject(s) ? arr(s.spans) : []))
        .filter(isJsonObject);
    });
    const byName = (prefix: string): JsonObject | undefined =>
      spans.find((span) => str(span.name)?.startsWith(prefix));
    const session = byName('session');
    const run = byName('invoke_agent');
    expect(session).toBeDefined();
    expect(run?.parentSpanId).toBe(session?.spanId);
    expect(byName('turn')?.parentSpanId).toBe(run?.spanId);
  });

  it('warns once when the endpoint cannot be reached and still finishes', async () => {
    const port = await closedPort();
    sandbox = await oneTurn();
    await sandbox.extensionsJson({
      telemetry: { otlp: { endpoint: `http://127.0.0.1:${port}` } },
    });
    const result = await sandbox.print('hi', { args: ['--approve'] });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Done.');
    const warnings = result.stderr
      .split('\n')
      .filter((line) => line.includes('Telemetry export'));
    expect(warnings).toHaveLength(1);
    expect(
      await readdir(join(sandbox.configDir, 'extensions', 'telemetry')),
    ).toHaveLength(1);
  });

  it('exports traces, metrics and logs with captured content to one collector, without the raw secret', async () => {
    const token = `ghp_${'a'.repeat(36)}`;
    const { url, posts } = await startCollector();
    sandbox = await oneTurn();
    await sandbox.extensionsJson({
      telemetry: { otlp: { endpoint: url } },
    });
    const result = await sandbox.print(`use ${token} please`, {
      args: ['--approve'],
      env: { OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT: 'span_and_event' },
    });
    expect(result.code, result.stderr).toBe(0);

    const paths = new Set(posts.map((post) => post.path));
    expect(paths).toEqual(new Set(['/v1/traces', '/v1/metrics', '/v1/logs']));
    for (const post of posts) {
      expect(JSON.stringify(post.body)).not.toContain(token);
    }

    const spans = posts
      .filter((post) => post.path === '/v1/traces')
      .flatMap((post) =>
        arr(post.body.resourceSpans)
          .flatMap((r) => (isJsonObject(r) ? arr(r.scopeSpans) : []))
          .flatMap((s) => (isJsonObject(s) ? arr(s.spans) : []))
          .filter(isJsonObject),
      );
    const chat = spans.find((span) => str(span.name)?.startsWith('chat'));
    const attributeKeys = arr(chat?.attributes).flatMap((attribute) =>
      isJsonObject(attribute) && str(attribute.key) ? [str(attribute.key)] : [],
    );
    expect(attributeKeys).toContain('gen_ai.input.messages');
  });
});
