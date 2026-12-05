import { appendFileSync, writeFileSync } from 'node:fs';

import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

const payload = Buffer.from([0, 1, 127, 128, 255, 10, 0, 195, 40]);
const script = `const fs = require('node:fs');
const file = 'transport.bin';
let owned = false;
try {
  const input = process.argv[1];
  if (input.length > 1368 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input)) throw Error('invalid base64');
  const bytes = Buffer.from(input, 'base64');
  if (bytes.length > 1024 || bytes.toString('base64') !== input) throw Error('invalid input');
  fs.writeFileSync(file, bytes, { flag: 'wx' });
  owned = true;
  if (fs.statSync(file).size > 1024) throw Error('output too large');
  const output = fs.readFileSync(file);
  if (output.length > 1024) throw Error('output too large');
  process.stdout.write(output.length + ':' + output.toString('base64'));
} finally {
  if (owned) fs.unlinkSync(file);
}`;

function quote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

// oxlint-disable-next-line import/no-default-export -- Pi extension entry point
export default function fixture(pi: ExtensionAPI): void {
  writeFileSync('events.jsonl', '', { flag: 'wx' });
  pi.on('tool_call', (event) => {
    appendFileSync('events.jsonl', `${JSON.stringify(event)}\n`);
  });
  pi.registerTool({
    name: 'bytes_probe',
    label: 'Bytes probe',
    description: 'Exercise nested binary transport',
    exposure: 'model-only',
    reachesTools: () => ['bash'],
    parameters: Type.Object({}),
    async execute(_id, _params, signal, _update, ctx) {
      const command = `${quote(process.env['TEST_NODE'] ?? '')} -e ${quote(script)} ${quote(payload.toString('base64'))}`;
      const options = signal === undefined ? {} : { signal };
      const transport = await ctx.executeTool('bash', { command }, options);
      let timeout;
      if (!transport.isError && transport.result.isError !== true) {
        timeout = await ctx.executeTool('bash', { command: 'sleep 3', timeout: 1 }, options);
      }
      writeFileSync('results.json', JSON.stringify({ command, transport, timeout }), { flag: 'wx' });
      return {
        content: [{ type: 'text', text: JSON.stringify({ transport, timeout }) }],
        details: {},
        isError:
          transport.isError ||
          transport.result.isError === true ||
          timeout?.isError === true ||
          timeout?.result.isError === true,
      };
    },
  });
  let calls = 0;
  pi.registerProvider('bytes-probe', {
    baseUrl: 'http://localhost',
    apiKey: 'fake',
    api: 'bytes-probe-api',
    models: [
      {
        id: 'fake',
        name: 'fake',
        reasoning: false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 100_000,
        maxTokens: 1000,
      },
    ],
    streamSimple: (model) => {
      const stream = createAssistantMessageEventStream();
      const first = calls++ === 0;
      const toolCall = { type: 'toolCall' as const, id: 'outer-1', name: 'bytes_probe', arguments: {} };
      const message = {
        role: 'assistant' as const,
        content: first ? [toolCall] : [{ type: 'text' as const, text: 'FINISHED' }],
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: first ? ('toolUse' as const) : ('stop' as const),
        timestamp: Date.now(),
      };
      queueMicrotask(() => {
        stream.push({ type: 'start', partial: message });
        if (first) {
          stream.push({ type: 'toolcall_start', contentIndex: 0, partial: message });
          stream.push({ type: 'toolcall_end', contentIndex: 0, toolCall, partial: message });
        } else {
          stream.push({ type: 'text_start', contentIndex: 0, partial: message });
          stream.push({ type: 'text_delta', contentIndex: 0, delta: 'FINISHED', partial: message });
          stream.push({ type: 'text_end', contentIndex: 0, content: 'FINISHED', partial: message });
        }
        stream.push({ type: 'done', reason: message.stopReason, message });
        stream.end();
      });
      return stream;
    },
  });
}
