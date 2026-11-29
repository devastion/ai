import type { IncomingMessage, ServerResponse } from 'node:http';
import { connect, createServer } from 'node:net';
import type { AddressInfo, Server } from 'node:net';

import { describe, expect, it } from 'vitest';

import { CALLBACK_PORT, createCallbackHandler, listenLoopback, REDIRECT_URI, sameState } from '../src/callback.ts';
import type { CallbackHandler, CallbackResult } from '../src/callback.ts';
import { describeClient, publicClient } from '../src/client.ts';
import type { ClientConfig } from '../src/client.ts';
import { buildConfig } from '../src/config.ts';

const FILE_PAIR = { clientId: 'file-id', clientSecret: 'file-secret' };
const ENV_PAIR = { ANTIGRAVITY_CLIENT_ID: 'env-id', ANTIGRAVITY_CLIENT_SECRET: 'env-secret' };

function clientOf(file: unknown, env: Record<string, string | undefined>): ClientConfig {
  return buildConfig(file, env).config.client;
}

const results: CallbackResult[] = [];
function record(result: CallbackResult): void {
  results.push(result);
}

const STATE = 'expected-state-value';

/** Plays one request against a handler and returns the status it answered with. */
function play(handler: CallbackHandler, url: string, method = 'GET'): number | undefined {
  let status: number | undefined;
  const response = {
    writeHead: (code: number) => {
      status = code;
      return response;
    },
    end: () => response,
  };
  handler({ url, method } as unknown as IncomingMessage, response as unknown as ServerResponse);
  return status;
}

/** Sends one raw HTTP/1.1 request line to 127.0.0.1 and returns the status line. */
async function rawRequest(port: number, line: string): Promise<string> {
  const socket = connect(port, '127.0.0.1');
  socket.setEncoding('utf8');
  socket.end(`${line}\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
  let text = '';
  for await (const chunk of socket) {
    text += String(chunk);
  }
  return text.split('\r\n')[0] ?? '';
}

async function occupy(): Promise<Server> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

describe('antigravity OAuth client and callback', () => {
  it('uses the built-in desktop client when no custom half is set', () => {
    const builtIn = publicClient();
    expect(clientOf(undefined, {})).toStrictEqual(builtIn);
    expect(builtIn.clientId).toMatch(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/u);
    expect(builtIn.clientSecret).toMatch(/^GOCSPX-[\w-]+$/u);
    expect(describeClient(builtIn)).toBe('built-in (Antigravity desktop)');
  });

  it('a complete environment pair wins over a complete file pair', () => {
    expect(clientOf(FILE_PAIR, ENV_PAIR)).toStrictEqual({
      clientId: 'env-id',
      clientSecret: 'env-secret',
      source: 'environment',
    });
  });

  it('a complete file pair is used when the environment sets neither half', () => {
    const client = clientOf(FILE_PAIR, {});
    expect(client).toStrictEqual({ clientId: 'file-id', clientSecret: 'file-secret', source: 'antigravity.json' });
    expect(describeClient(client)).toBe('custom (antigravity.json)');
  });

  it('file values may name environment variables', () => {
    expect(clientOf({ clientId: '$MY_ID', clientSecret: '$MY_SECRET' }, { MY_ID: 'a', MY_SECRET: 'b' })).toStrictEqual({
      clientId: 'a',
      clientSecret: 'b',
      source: 'antigravity.json',
    });
  });

  it('a complete environment pair ignores a half-set file pair', () => {
    expect(clientOf({ clientId: 'file-id' }, ENV_PAIR)).toMatchObject({ source: 'environment' });
  });

  it.each([
    ['environment id only', {}, { ANTIGRAVITY_CLIENT_ID: 'env-id' }, /ANTIGRAVITY_CLIENT_SECRET is not set/u],
    [
      'environment secret only, file pair complete',
      FILE_PAIR,
      { ANTIGRAVITY_CLIENT_SECRET: 'env-secret' },
      /ANTIGRAVITY_CLIENT_ID is not set/u,
    ],
    ['file id only', { clientId: 'file-id' }, {}, /"clientSecret" is not set/u],
    ['file secret only', { clientSecret: 'file-secret' }, {}, /"clientId" is not set/u],
    [
      'file secret from an unset variable',
      { clientId: 'file-id', clientSecret: '$UNSET' },
      {},
      /"clientSecret" does not resolve to a value/u,
    ],
    [
      'both file values from unset variables',
      { clientId: '$UNSET_ID', clientSecret: '$UNSET_SECRET' },
      {},
      /"clientId" does not resolve to a value; "clientSecret" does not resolve to a value/u,
    ],
    [
      'both file values refused or of the wrong type',
      { clientId: '!pass show id', clientSecret: 42 },
      {},
      /"clientId" does not resolve to a value; "clientSecret" does not resolve to a value/u,
    ],
    [
      'both file values empty',
      { clientId: '', clientSecret: '' },
      {},
      /"clientId" does not resolve to a value; "clientSecret" does not resolve to a value/u,
    ],
  ])(
    'an incomplete custom pair (%s) is an error, never replaced by or mixed with another source',
    (_name, file, env, pattern) => {
      const { config, warnings } = buildConfig(file, env);
      expect('error' in config.client ? config.client.error : 'no error').toMatch(pattern);
      expect({ warned: warnings.some((warning) => pattern.test(warning)) }).toStrictEqual({ warned: true });
      expect(JSON.stringify(config.client)).not.toMatch(/file-secret|env-secret|file-id|env-id/u);
    },
  );

  it('two unset references refuse the client even when other config is fine', () => {
    const { config } = buildConfig({ clientId: '$NO_SUCH_ID', clientSecret: '$NO_SUCH_SECRET', projectId: 'p' }, {});
    expect([config.projectId, 'error' in config.client]).toStrictEqual(['p', true]);
    expect(describeClient(config.client)).toMatch(/^invalid \(/u);
  });

  it('the redirect is the fixed localhost:51121 callback', () => {
    expect([REDIRECT_URI, CALLBACK_PORT]).toStrictEqual(['http://localhost:51121/oauth-callback', 51_121]);
  });

  it('the handler answers malformed targets with 400 and delivers nothing', () => {
    const handler = createCallbackHandler(STATE, record);
    const before = results.length;
    const statuses = [
      `//host:99999/oauth-callback?code=c&state=${STATE}`,
      `//[bad/oauth-callback?code=c&state=${STATE}`,
      `http://%zz/oauth-callback?code=c&state=${STATE}`,
    ].map((target) => play(handler, target));
    expect(statuses).toStrictEqual([400, 400, 400]);
    expect(results).toHaveLength(before);
  });

  it('the handler ignores a wrong or missing state and still accepts the right one once', () => {
    const handler = createCallbackHandler(STATE, record);
    const before = results.length;
    expect([
      play(handler, '/oauth-callback?code=c&state=wrong'),
      play(handler, '/oauth-callback?code=c'),
      play(handler, `/oauth-callback?code=c&state=${STATE}-longer`),
      play(handler, '/oauth-callback?error=access_denied'),
      play(handler, `/oauth-callback?code=c&state=${STATE}`, 'POST'),
    ]).toStrictEqual([400, 400, 400, 400, 405]);
    expect(results).toHaveLength(before);
    expect(play(handler, `/oauth-callback?code=good&state=${STATE}`)).toBe(200);
    expect(play(handler, `/oauth-callback?code=again&state=${STATE}`)).toBe(410);
    expect(results.slice(before)).toStrictEqual([{ code: 'good', state: STATE, error: undefined }]);
  });

  it('sameState compares exactly', () => {
    expect([
      sameState(STATE, STATE),
      sameState(undefined, STATE),
      sameState(`${STATE}x`, STATE),
      sameState('', STATE),
    ]).toStrictEqual([true, false, false, false]);
  });

  it('the real listener survives a malformed request target', async () => {
    const listener = await listenLoopback(createCallbackHandler(STATE, record), 0);
    const before = results.length;
    try {
      const first = await rawRequest(listener.port, `GET //host:99999/oauth-callback?code=c&state=${STATE} HTTP/1.1`);
      const second = await rawRequest(listener.port, 'GET /oauth-callback?code=c&state=wrong HTTP/1.1');
      expect([first, second]).toStrictEqual(['HTTP/1.1 400 Bad Request', 'HTTP/1.1 400 Bad Request']);
      expect(results).toHaveLength(before);
    } finally {
      listener.close();
    }
  });

  it('the real listener binds 127.0.0.1 and closes', async () => {
    const listener = await listenLoopback(createCallbackHandler(STATE, record), 0);
    const before = results.length;
    try {
      const response = await fetch(`http://127.0.0.1:${listener.port}/elsewhere`);
      expect([response.status, results.length]).toStrictEqual([404, before]);
    } finally {
      listener.close();
    }
  });

  it('a busy callback port gives a clear error', async () => {
    const busy = await occupy();
    try {
      const { port } = busy.address() as AddressInfo;
      await expect(listenLoopback(createCallbackHandler(STATE, record), port)).rejects.toThrow(
        new RegExp(`port ${port} is in use`, 'u'),
      );
    } finally {
      busy.close();
    }
  });
});
