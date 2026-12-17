export type Session =
  | 'welcome'
  | 'conversation'
  | 'tools'
  | 'editor'
  | 'reader'
  | 'palette'
  | 'ui-preview';

export function sessionFile(cwd: string, session: Session) {
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const header = {
    type: 'session',
    version: 3,
    id: '95501986-b661-4f66-8307-013420905028',
    timestamp,
    cwd,
  };
  const assistant = {
    role: 'assistant',
    api: 'openai-responses',
    provider: 'openai',
    model: 'gpt-5',
    usage: {
      input: 1840,
      output: 216,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2056,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: now,
  };
  const messages = [
    {
      role: 'user',
      content:
        'Why does the server ignore PORT=0? I need an ephemeral port for integration tests.',
      timestamp: now,
    },
    ...(session === 'tools'
      ? [
          {
            ...assistant,
            stopReason: 'toolUse',
            content: [
              {
                type: 'toolCall',
                id: 'read-config',
                name: 'read',
                arguments: { path: 'src/config.ts' },
              },
            ],
          },
          {
            role: 'toolResult',
            toolCallId: 'read-config',
            toolName: 'read',
            isError: false,
            timestamp: now,
            content: [
              {
                type: 'text',
                text: 'export const port = Number(process.env.PORT) || 3000;',
              },
            ],
          },
        ]
      : []),
    {
      ...assistant,
      content: [
        {
          type: 'text',
          text: 'The `||` fallback treats **zero** as false. Apply the default before converting the string to a number.\n\n```ts\nexport const port = Number(process.env.PORT ?? 3000);\n```\n\n- `PORT=0` lets the OS pick a free port.\n- An unset `PORT` still selects `3000`.\n\nRead the assigned port from `server.address()` after the server starts listening.',
        },
      ],
    },
  ];
  const ids = messages.map((_, i) => String(i + 1).padStart(8, '0'));
  const entries =
    session === 'welcome'
      ? []
      : messages.map((message, i) => ({
          type: 'message',
          id: ids[i],
          parentId: ids[i - 1] ?? null,
          timestamp,
          message,
        }));
  return (
    [header, ...entries].map((entry) => JSON.stringify(entry)).join('\n') + '\n'
  );
}
