import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { publicClient } from '../src/client.ts';
import { scrubSecrets } from '../src/errors.ts';
import { createInteraction, json } from './fake-net.ts';
import { ACCESS, CLIENT_SECRET, createHarness, REFRESH, routeStream, TOKEN_URL, userContext } from './fake-pi.ts';

const CODE = 'PLANTED-CODE-9f8e7d6c5b';
const SRC = join(import.meta.dirname, '..', 'src');

function leaks(texts: ReadonlyArray<string | undefined>, secrets: readonly string[]): string[] {
  return secrets.filter((secret) => texts.some((text) => text?.includes(secret) === true));
}

describe('antigravity secrets', () => {
  it('case 23: planted tokens never appear in stream errors or notifications', async () => {
    const h = await createHarness();
    await h.seed();
    const echo = `Bearer ${ACCESS} refresh_token=${REFRESH} "access_token": "${ACCESS}" ${ACCESS}`;
    routeStream(h, () => json(500, { error: { message: echo } }));
    const server = await h.complete(userContext());
    routeStream(h, () => {
      throw new Error(`socket closed while sending ${ACCESS}`);
    });
    const network = await h.complete(userContext());
    await h.command('status');
    await h.command('bogus');
    expect(server.errorMessage).toContain('server error (500)');
    expect(network.errorMessage).toContain('socket closed');
    expect(
      leaks(
        [server.errorMessage, network.errorMessage, ...h.notifications.map((item) => item.message)],
        [ACCESS, REFRESH, CLIENT_SECRET],
      ),
    ).toStrictEqual([]);
  });

  it('case 23: a failed refresh does not echo the refresh token or the client secret', async () => {
    const h = await createHarness();
    await h.seed({ expires: Date.now() - 1000 });
    h.net.route(TOKEN_URL, () =>
      json(500, { error: 'server_error', detail: `refresh_token=${REFRESH}&client_secret=${CLIENT_SECRET}` }),
    );
    const message = await h.complete(userContext());
    expect(message.stopReason).toBe('error');
    expect(leaks([message.errorMessage], [REFRESH, CLIENT_SECRET, ACCESS])).toStrictEqual([]);
  });

  it('case 23: a failed login does not echo the code, the verifier or the client secret', async () => {
    const h = await createHarness();
    const verifier: { value: string | undefined } = { value: undefined };
    h.net.route(TOKEN_URL, (call) => {
      const form = new URLSearchParams(call.body);
      verifier.value = form.get('code_verifier') ?? undefined;
      return json(400, {
        error: 'invalid_request',
        error_description: `bad code ${form.get('code')} verifier ${form.get('code_verifier')} secret ${form.get('client_secret')}`,
      });
    });
    const flow = createInteraction({
      answer: (url) => `http://localhost:51121/oauth-callback?code=${CODE}&state=${url.searchParams.get('state')}`,
    });
    const failure = await h
      .login(flow.interaction)
      .then(() => 'no error')
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    expect(failure).toContain('request failed (400)');
    expect(verifier.value).toBeDefined();
    expect(
      leaks(
        [
          failure,
          ...flow.events.map((event) => JSON.stringify(event)).filter((text) => !text.includes('auth_url')),
          ...h.notifications.map((item) => item.message),
        ],
        [CODE, verifier.value ?? '', CLIENT_SECRET],
      ),
    ).toStrictEqual([]);
  });

  it('case 23: a network error during login does not echo the code or the client secret', async () => {
    const h = await createHarness();
    h.net.route(TOKEN_URL, (call) => {
      throw new Error(`failed: ${call.body}`);
    });
    const flow = createInteraction({
      answer: (url) => `http://localhost:51121/oauth-callback?code=${CODE}&state=${url.searchParams.get('state')}`,
    });
    const failure = await h
      .login(flow.interaction)
      .then(() => 'no error')
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    expect(failure).not.toBe('no error');
    expect(leaks([failure], [CODE, CLIENT_SECRET])).toStrictEqual([]);
  });

  it('case 23: scrubSecrets removes known literals, bearer tokens, Google token shapes and key-value forms', () => {
    const text = `Bearer abc.def ya29.a0AbCdEf 1//0gABCDEFGHIJKLMNOPQRST GOCSPX-abcdef client_secret=hunter22 "refresh_token": "r-token-1" literal-secret-value`;
    const clean = scrubSecrets(text, ['literal-secret-value']);
    expect(
      leaks(
        [clean],
        ['abc.def', 'ya29.a0AbCdEf', '1//0gABCDEF', 'GOCSPX-abcdef', 'hunter22', 'r-token-1', 'literal-secret-value'],
      ),
    ).toStrictEqual([]);
  });

  it('case 23: a failed refresh with the built-in client does not echo its secret', async () => {
    const builtIn = publicClient();
    const h = await createHarness({ config: { client: builtIn } });
    await h.seed({ expires: Date.now() - 1000 });
    h.net.route(TOKEN_URL, (call) => json(500, { error: 'server_error', detail: call.body }));
    const message = await h.complete(userContext());
    expect(message.stopReason).toBe('error');
    expect(leaks([message.errorMessage], [builtIn.clientSecret, REFRESH])).toStrictEqual([]);
  });

  // The built-in public desktop client is stored base64-encoded in src/client.ts, so no plain literal appears.
  it('case 23: no source file holds a plain OAuth client id or secret, or a token', () => {
    const patterns = [
      /\d{6,}-[a-z0-9]{16,}\.apps\.googleusercontent\.com/u,
      /GOCSPX-[\w-]{16,}/u,
      /ya29\.[\w-]{16,}/u,
      /1\/\/0[\w-]{16,}/u,
    ];
    const found: string[] = [];
    for (const name of readdirSync(SRC)) {
      const text = readFileSync(join(SRC, name), 'utf8');
      for (const pattern of patterns) {
        if (pattern.test(text)) {
          found.push(`${name}: ${pattern.source}`);
        }
      }
    }
    expect(found).toStrictEqual([]);
  });
});
