import { describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import redactExtension from '../src/index.ts';
import {
  BUILTIN_SECRETS,
  compilePatterns,
  createRedact,
  envSecrets,
} from '../src/secrets.ts';
import { tightenProject } from '../src/merge.ts';

vi.mock('@devastion/config/extension', async () => {
  const { Value } = await import('typebox/value');
  return {
    defineExtensionConfig: (
      _pi: unknown,
      options: { schema: Parameters<typeof Value.Default>[0] },
    ) => ({
      get: () => Value.Default(options.schema, {}),
      onChange: () => () => undefined,
    }),
  };
});

const redact = createRedact(BUILTIN_SECRETS);

describe('built-in secrets', () => {
  it.each([
    ['AWS access key', 'AKIAIOSFODNN7EXAMPLE'],
    ['GitHub token', `ghp_${'a'.repeat(36)}`],
    ['GitHub token', `github_pat_${'b'.repeat(30)}`],
    ['GitLab token', `glpat-${'c'.repeat(20)}`],
    ['API key', `sk-ant-api03-${'d'.repeat(30)}`],
    ['Stripe key', `sk_live_${'e'.repeat(24)}`],
    ['Slack token', `xoxb-${'1'.repeat(24)}`],
    ['Google API key', `AIza${'f'.repeat(35)}`],
    ['npm token', `npm_${'g'.repeat(36)}`],
    ['JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcdefghijkl'],
  ])('%s', (kind, secret) => {
    const out = redact(`value: ${secret} end`);
    expect(out).toBe(`value: [REDACTED:${kind}] end`);
  });

  it('replaces only the secret part of bearer headers and connection strings', () => {
    expect(redact(`Authorization: Bearer ${'h'.repeat(32)}`)).toBe(
      'Authorization: Bearer [REDACTED:bearer token]',
    );
    expect(redact('postgres://app:hunter2secret@db:5432/app')).toBe(
      'postgres://app:[REDACTED:password]@db:5432/app',
    );
  });

  it('replaces whole private key blocks, also unterminated ones', () => {
    const key = [
      '-----BEGIN OPENSSH PRIVATE KEY-----',
      'b3BlbnNzaC1rZXktdjEAAAAABG5vbmU=',
      '-----END OPENSSH PRIVATE KEY-----',
    ].join('\n');
    expect(redact(`before\n${key}\nafter`)).toBe(
      'before\n[REDACTED:private key]\nafter',
    );
    expect(redact('-----BEGIN RSA PRIVATE KEY-----\nMIIEow')).toBe(
      '[REDACTED:private key]',
    );
  });

  it('leaves ordinary text alone', () => {
    const text = 'sk-short ghp_abc https://example.com/path user@host';
    expect(redact(text)).toBe(text);
  });
});

describe('environment and custom secrets', () => {
  it('redacts the values of secret-named variables of 8 or more characters', () => {
    const secrets = envSecrets({
      DEPLOY_TOKEN: 'abc.def+123',
      DB_PASSWORD: 'p4ss-w0rd!',
      SHORT_KEY: 'abc',
      EDITOR: 'nvim-editor',
    });
    const out = createRedact(secrets)(
      'token abc.def+123 pw p4ss-w0rd! short abc editor nvim-editor',
    );
    expect(out).toBe(
      'token [REDACTED:env DEPLOY_TOKEN] pw [REDACTED:env DB_PASSWORD] short abc editor nvim-editor',
    );
  });

  it('compiles custom patterns, using the secret group, and reports invalid ones', () => {
    const { secrets, invalid } = compilePatterns([
      { kind: 'internal', pattern: 'int_[0-9]{6}' },
      { kind: 'pin', pattern: String.raw`pin=(?<secret>\d+)` },
      { kind: 'bad', pattern: '(' },
    ]);
    expect(invalid).toEqual(['(']);
    expect(createRedact(secrets)('int_123456 pin=4242')).toBe(
      '[REDACTED:internal] pin=[REDACTED:pin]',
    );
  });
});

describe('project layer only tightens', () => {
  it('keeps redaction on and adds patterns', () => {
    const below = {
      enabled: true,
      patterns: [{ kind: 'a', pattern: 'a' }],
    };
    expect(
      tightenProject(
        { enabled: false, patterns: [{ kind: 'b', pattern: 'b' }] },
        below,
      ),
    ).toEqual({
      enabled: true,
      patterns: [
        { kind: 'a', pattern: 'a' },
        { kind: 'b', pattern: 'b' },
      ],
    });
  });
});

interface TextPart {
  type: string;
  text: string;
}

interface FakeMessage {
  role: string;
  content: string | Array<TextPart>;
  timestamp: number;
}

interface HookEvent {
  toolName?: string;
  input?: {
    path?: string;
    content?: string;
    command?: string;
    edits?: Array<{ oldText: string; newText: string }>;
  };
  content?: Array<TextPart>;
  messages?: Array<FakeMessage>;
}

type HookResult =
  | { block: true; reason: string }
  | { content: Array<TextPart> }
  | { messages: Array<FakeMessage> }
  | undefined;

type Handler = (event: HookEvent, ctx: Record<string, never>) => HookResult;

function load(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  const fake = {
    on: (event: string, handler: Handler) => {
      handlers.set(event, handler);
    },
    getSettings: () => ({}),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  redactExtension(fake as unknown as ExtensionAPI);
  return handlers;
}

function handler(handlers: Map<string, Handler>, name: string): Handler {
  const found = handlers.get(name);
  if (found === undefined) {
    throw new Error(`no ${name} handler`);
  }
  return found;
}

describe('extension', () => {
  const handlers = load();
  const token = `ghp_${'z'.repeat(36)}`;

  it('redacts tool results and keeps the secret out', () => {
    const result = handler(handlers, 'tool_result')(
      {
        toolName: 'bash',
        content: [{ type: 'text', text: `GH=${token}` }],
      },
      {},
    );
    expect(result).toEqual({
      content: [{ type: 'text', text: 'GH=[REDACTED:GitHub token]' }],
    });
    expect(JSON.stringify(result)).not.toContain(token);
  });

  it('returns nothing when a tool result has no secret', () => {
    expect(
      handler(handlers, 'tool_result')(
        { toolName: 'bash', content: [{ type: 'text', text: 'ok' }] },
        {},
      ),
    ).toBeUndefined();
  });

  it('redacts model requests and keeps unchanged messages', () => {
    const clean = { role: 'user', content: 'hello', timestamp: 1 };
    const leaked = {
      role: 'user',
      content: [{ type: 'text', text: `use ${token}` }],
      timestamp: 2,
    };
    const result = handler(handlers, 'context_with_system')(
      { messages: [clean, leaked] },
      {},
    );
    expect(result).toEqual({
      messages: [
        clean,
        {
          ...leaked,
          content: [{ type: 'text', text: 'use [REDACTED:GitHub token]' }],
        },
      ],
    });
    expect(
      handler(handlers, 'context_with_system')({ messages: [clean] }, {}),
    ).toBeUndefined();
  });

  it('blocks writes and edits whose new text has a marker', () => {
    const toolCall = handler(handlers, 'tool_call');
    expect(
      toolCall(
        {
          toolName: 'write',
          input: { path: '.envrc', content: 'T=[REDACTED:GitHub token]' },
        },
        {},
      ),
    ).toMatchObject({ block: true });
    expect(
      toolCall(
        {
          toolName: 'edit',
          input: {
            path: 'a.ts',
            edits: [{ oldText: 'x', newText: '[REDACTED:env API_KEY]' }],
          },
        },
        {},
      ),
    ).toMatchObject({ block: true });
    expect(
      toolCall(
        { toolName: 'write', input: { path: 'a.ts', content: 'ok' } },
        {},
      ),
    ).toBeUndefined();
    expect(
      toolCall(
        { toolName: 'bash', input: { command: 'grep REDACTED log' } },
        {},
      ),
    ).toBeUndefined();
  });
});
