import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  createSandbox,
  isJsonObject,
  parseJsonLines,
  startMockModel,
  str,
} from '../src/index.ts';
import type { JsonObject, MockModel, Sandbox } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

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

    // No XDG variables in the sandbox: the state dir is the config dir.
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
});
