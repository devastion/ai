// A scripted model for driving a built agent deterministically: an OpenAI chat-completions endpoint on 127.0.0.1 that
// answers each request with the next scripted turn (text and/or tool calls) and records every request, so tests can
// read the tool results the agent sent back. No network, no API key.
import { createServer } from 'node:http';
import { arr, isJsonObject, parseObject, str } from './json.ts';
import type { JsonObject } from './json.ts';

export interface ToolCall {
  name: string;
  arguments: JsonObject;
}

export interface Turn {
  text?: string;
  toolCalls?: Array<ToolCall>;
}

export interface ChatMessage {
  role: string;
  /** The message text (text parts joined). */
  text: string;
  toolCallId?: string;
}

export interface ChatRequest {
  model: string;
  messages: Array<ChatMessage>;
  /** Names of the tools the agent offered. */
  tools: Array<string>;
}

interface Delta {
  role?: 'assistant';
  content?: string;
  tool_calls?: Array<{
    index: number;
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

/** The next turn for a request; `index` counts requests from 0. */
export type Script =
  | ReadonlyArray<Turn>
  | ((request: ChatRequest, index: number) => Turn);

export interface MockModel {
  /** The provider's base URL, for models.json. */
  baseUrl: string;
  provider: string;
  model: string;
  requests: Array<ChatRequest>;
  /** Text of every tool result the agent sent, in order, with the tool call id. */
  toolResults(): Array<{ id: string; text: string }>;
  close(): Promise<void>;
}

function messageText(content: JsonObject[string] | undefined): string {
  if (typeof content === 'string') {
    return content;
  }
  return arr(content)
    .map((part) => (isJsonObject(part) ? (str(part.text) ?? '') : ''))
    .join('');
}

function parseRequest(body: string): ChatRequest {
  const raw = parseObject(body);
  return {
    model: str(raw.model) ?? '',
    messages: arr(raw.messages)
      .filter(isJsonObject)
      .map((m) => {
        const toolCallId = str(m.tool_call_id);
        return {
          role: str(m.role) ?? '',
          text: messageText(m.content),
          ...(toolCallId !== undefined && { toolCallId }),
        };
      }),
    tools: arr(raw.tools)
      .filter(isJsonObject)
      .map((t) =>
        isJsonObject(t.function) ? (str(t.function.name) ?? '') : '',
      ),
  };
}

export async function startMockModel(script: Script): Promise<MockModel> {
  const requests: Array<ChatRequest> = [];
  const next = (request: ChatRequest, index: number): Turn =>
    typeof script === 'function'
      ? script(request, index)
      : (script[index] ?? { text: 'Done.' });

  const server = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
    });
    req.on('end', () => {
      if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
        res.writeHead(404).end();
        return;
      }
      const request = parseRequest(body);
      const index = requests.length;
      requests.push(request);
      const turn = next(request, index);
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
      });
      const send = (delta: Delta, finish?: string): void => {
        const chunk = {
          id: `mock-${index}`,
          object: 'chat.completion.chunk',
          created: 0,
          model: request.model,
          choices: [{ index: 0, delta, finish_reason: finish ?? null }],
          ...(finish !== undefined && {
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        };
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      };
      send({ role: 'assistant', content: turn.text ?? '' });
      (turn.toolCalls ?? []).forEach((call, i) => {
        send({
          tool_calls: [
            {
              index: i,
              id: `call_${index}_${i}`,
              type: 'function',
              function: {
                name: call.name,
                arguments: JSON.stringify(call.arguments),
              },
            },
          ],
        });
      });
      send(
        {},
        turn.toolCalls && turn.toolCalls.length > 0 ? 'tool_calls' : 'stop',
      );
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the mock model has no TCP address');
  }
  const { port } = address;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    provider: 'harness',
    model: 'mock',
    requests,
    toolResults: () =>
      requests
        .at(-1)
        ?.messages.filter((m) => m.role === 'tool')
        .map((m) => ({
          id: m.toolCallId ?? '',
          text: m.text,
        })) ?? [],
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
