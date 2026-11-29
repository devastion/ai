import type { Context } from '@earendil-works/pi-ai';
import { describe, expect, it, vi } from 'vitest';

import { buildConfig, validateBaseUrl } from '../src/config.ts';
import type { Envelope } from '../src/convert.ts';
import { DEFAULT_BASE_URL } from '../src/meta.ts';
import type { FunctionDeclaration } from '../src/schema.ts';
import { bodyOf, fixture, sse } from './fake-net.ts';
import type { Responder } from './fake-net.ts';
import { createHarness, routeStream } from './fake-pi.ts';

function ok(): ReturnType<Responder> {
  return sse([fixture('text.sse')]);
}

const READ_TOOL = {
  name: 'read',
  description: 'Reads a file',
  parameters: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    additionalProperties: false,
    properties: {
      path: { type: 'string', const: 'a.txt' },
      mode: { type: 'string', enum: ['r', 'w'], default: 'r' },
    },
    required: ['path'],
  },
};
const WRITE_TOOL = {
  name: 'write',
  description: 'Writes a file',
  parameters: { type: 'object', properties: { text: { type: 'string' } } },
};

type Harness = Awaited<ReturnType<typeof createHarness>>;

function requestOf(h: Harness, index = 0): Envelope['request'] {
  return bodyOf(h.streamCalls()[index]).request;
}

function declarationsOf(h: Harness, index = 0): FunctionDeclaration[] {
  return requestOf(h, index).tools?.[0].functionDeclarations ?? [];
}

const USER_X: Context = { messages: [{ role: 'user', content: 'x', timestamp: 0 }] };
const ZERO_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

async function loggedIn(
  overrides: Parameters<typeof createHarness>[0] = {},
): Promise<Awaited<ReturnType<typeof createHarness>>> {
  const h = await createHarness(overrides);
  await h.seed();
  routeStream(h, ok);
  return h;
}

describe('antigravity request building', () => {
  it('case 9: system prompt, mid-conversation system message and tools become one request', async () => {
    const h = await loggedIn();
    const context: Context = {
      systemPrompt: 'Base prompt',
      tools: [READ_TOOL],
      messages: [
        { role: 'user', content: 'one', timestamp: 0 },
        { role: 'system', content: 'Later instruction', toolsAdded: [WRITE_TOOL], timestamp: 0 },
        { role: 'user', content: 'two', timestamp: 0 },
      ],
    };
    await h.complete(context);
    const request = requestOf(h);
    const parts = request.systemInstruction?.parts ?? [];
    expect(parts).toHaveLength(1);
    expect(parts[0]?.text).toContain('Base prompt');
    expect(parts[0]?.text).toContain('Later instruction');
    expect(request.contents.map((content) => content.role)).not.toContain('system');
    const declarations = declarationsOf(h);
    expect(declarations.map((tool) => tool.name)).toStrictEqual(['read', 'write']);
    expect(declarations[0]?.parametersJsonSchema).toStrictEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', enum: ['a.txt'] },
        mode: { type: 'string', enum: ['r', 'w'], default: 'r' },
      },
      required: ['path'],
    });
    expect(declarations[0]).not.toHaveProperty('parameters');
  });

  it('case 9: Claude tools get the legacy parameters field without unsupported keywords', async () => {
    const h = await loggedIn();
    await h.complete({ ...USER_X, tools: [READ_TOOL] }, {}, 'claude-sonnet-4-5');
    const [declaration] = declarationsOf(h);
    expect(declaration).not.toHaveProperty('parametersJsonSchema');
    expect(declaration?.parameters).toStrictEqual({
      type: 'object',
      properties: {
        path: { type: 'string', enum: ['a.txt'] },
        mode: { type: 'string', enum: ['r', 'w'] },
      },
      required: ['path'],
    });
  });

  it('case 9: a property named like a keyword is kept', async () => {
    const h = await loggedIn();
    const parameters = {
      type: 'object',
      properties: { default: { type: 'string' }, $schema: { type: 'string' } },
    };
    await h.complete({ ...USER_X, tools: [{ name: 'odd', description: 'd', parameters }] });
    expect(declarationsOf(h)[0]?.parametersJsonSchema).toStrictEqual(parameters);
  });

  it('case 10: a payload replaced by onPayload is what is sent', async () => {
    const h = await loggedIn();
    const seen: unknown[] = [];
    await h.complete(USER_X, {
      onPayload: (payload) => {
        seen.push(payload);
        return { replaced: true };
      },
    });
    expect(h.streamCalls()[0]?.body).toBe('{"replaced":true}');
    expect(seen[0]).toMatchObject({ model: 'gemini-3-pro-high', project: 'proj-1' });
  });

  it('case 10: onPayload returning nothing keeps the original payload', async () => {
    const h = await loggedIn();
    await h.complete(USER_X, { onPayload: vi.fn<() => void>() });
    expect(bodyOf(h.streamCalls()[0]).model).toBe('gemini-3-pro-high');
  });

  it('case 13: a tool call from another provider is sent without a signature', async () => {
    const h = await loggedIn();
    await h.complete({
      messages: [
        { role: 'user', content: 'go', timestamp: 0 },
        {
          role: 'assistant',
          provider: 'anthropic',
          api: 'anthropic-messages',
          model: 'claude-x',
          usage: ZERO_USAGE,
          stopReason: 'toolUse',
          timestamp: 0,
          content: [
            { type: 'thinking', thinking: 'foreign thought', thinkingSignature: 'Zm9yZWlnbg==' },
            {
              type: 'toolCall',
              id: 'toolu_01',
              name: 'read',
              arguments: { path: 'a' },
              thoughtSignature: 'Zm9yZWlnbg==',
            },
          ],
        },
        {
          role: 'toolResult',
          toolCallId: 'toolu_01',
          toolName: 'read',
          content: [{ type: 'text', text: 'data' }],
          isError: false,
          timestamp: 0,
        },
      ],
    });
    const { contents } = requestOf(h);
    expect(contents[1]?.parts).toStrictEqual([
      { text: 'foreign thought' },
      { functionCall: { name: 'read', args: { path: 'a' }, id: 'toolu_01' } },
    ]);
    expect(contents[2]?.parts).toStrictEqual([
      { functionResponse: { name: 'read', response: { output: 'data' }, id: 'toolu_01' } },
    ]);
  });

  it('case 22: thinking off sends no thinkingConfig; high sends a budget', async () => {
    const h = await loggedIn();
    await h.complete(USER_X);
    await h.complete(USER_X, { reasoning: 'high' });
    expect(requestOf(h, 0).generationConfig).toStrictEqual({});
    expect(requestOf(h, 1).generationConfig).toStrictEqual({
      thinkingConfig: { includeThoughts: true, thinkingBudget: 24_576 },
      maxOutputTokens: 65_535,
    });
  });

  it('case 22: a custom budget is clamped below the output limit and a non-reasoning model gets none', async () => {
    const h = await loggedIn();
    await h.complete(USER_X, { reasoning: 'high', maxTokens: 4096, thinkingBudgets: { high: 50_000 } });
    await h.complete(USER_X, { reasoning: 'high' }, 'claude-sonnet-4-5');
    expect(requestOf(h, 0).generationConfig).toStrictEqual({
      thinkingConfig: { includeThoughts: true, thinkingBudget: 3072 },
      maxOutputTokens: 4096,
    });
    expect(requestOf(h, 1).generationConfig).toStrictEqual({});
  });

  it('case 24: http and non-googleapis base URLs are rejected', () => {
    const bad = [
      'http://cloudcode-pa.googleapis.com',
      'https://evil.example.com',
      'https://googleapis.com.evil.example.com',
      'https://cloudcode-pa.googleapis.com@evil.example.com',
      'https://user:pw@cloudcode-pa.googleapis.com',
      'https://cloudcode-pa.googleapis.com/?x=1',
      'not a url',
    ];
    for (const value of bad) {
      expect(() => validateBaseUrl(value)).toThrow(/antigravity: baseUrl/u);
    }
    expect(validateBaseUrl('https://daily-cloudcode-pa.googleapis.com/')).toBe(
      'https://daily-cloudcode-pa.googleapis.com',
    );
  });

  it('case 24: a bad configured or env base URL falls back to the default with a warning', () => {
    const { config, warnings } = buildConfig(
      { baseUrl: 'http://x.googleapis.com' },
      { ANTIGRAVITY_BASE_URL: 'https://evil.example.com' },
    );
    expect(config.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(warnings).toHaveLength(2);
  });

  it('case 24: a request to a model with a bad base URL sends nothing', async () => {
    const h = await loggedIn();
    const bad = { ...h.model(), baseUrl: 'https://evil.example.com' };
    const message = await h.models.completeSimple(bad, USER_X);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('baseUrl host must be *.googleapis.com');
    expect(h.net.calls).toHaveLength(0);
  });

  it('runtime override: the configured model id is what goes on the wire', async () => {
    const h = await loggedIn({ config: { runtimeModel: 'gemini-override-1' } });
    await h.complete(USER_X);
    expect(bodyOf(h.streamCalls()[0]).model).toBe('gemini-override-1');
  });

  it('runtime override: the environment variable wins over antigravity.json', () => {
    const { config } = buildConfig({ runtimeModel: 'from-file' }, { ANTIGRAVITY_RUNTIME_MODEL: 'from-env' });
    expect(config.runtimeModel).toBe('from-env');
  });
});
