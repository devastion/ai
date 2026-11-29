import { createHash } from 'node:crypto';

import { normalizeContext } from '@earendil-works/pi-ai';
import { describe, expect, it } from 'vitest';

import { FAMILIES } from '../src/catalog.ts';
import { publicClient } from '../src/client.ts';
import { buildConfig } from '../src/config.ts';
import { SCOPES } from '../src/google.ts';
import { NOT_LOGGED_IN, PROVIDER_ID, SESSION_EXPIRED } from '../src/meta.ts';
import { bodyOf, createInteraction, fixture, json, sse, STREAM_PATH } from './fake-net.ts';
import type { Responder } from './fake-net.ts';
import { ACCESS, CLIENT_ID, CLIENT_SECRET, createHarness, routeStream, TOKEN_URL, userContext } from './fake-pi.ts';

const NEW_ACCESS = 'ya29.NEW-ACCESS-TOKEN-0002';
function tokenOk(): ReturnType<Responder> {
  return json(200, { access_token: NEW_ACCESS, expires_in: 3600 });
}
function loadOk(): ReturnType<Responder> {
  return json(200, { cloudaicompanionProject: 'proj-discovered', currentTier: { id: 'free-tier' } });
}
function userinfoOk(): ReturnType<Responder> {
  return json(200, { email: 'login@example.com' });
}
function codeToken(): ReturnType<Responder> {
  return json(200, {
    access_token: 'ya29.LOGIN-ACCESS-0003',
    refresh_token: '1//LOGIN-REFRESH-0123456789',
    expires_in: 3600,
  });
}

function sha256Url(text: string): string {
  return createHash('sha256').update(text).digest('base64url');
}

async function loginSetup(): Promise<Awaited<ReturnType<typeof createHarness>>> {
  const h = await createHarness();
  h.net.route(TOKEN_URL, codeToken);
  h.net.route('loadCodeAssist', loadOk);
  h.net.route('userinfo', userinfoOk);
  return h;
}

describe('antigravity login and session', () => {
  it('case 1: not logged in, provider is in /login, fallback models are listed', async () => {
    const h = await createHarness();
    expect(h.providers.map((provider) => provider.id)).toStrictEqual([PROVIDER_ID]);
    expect(h.provider.auth.oauth?.name).toBe('Google Antigravity');
    expect(h.models.getModels(PROVIDER_ID).map((model) => model.id)).toStrictEqual(Object.keys(FAMILIES));
    await expect(h.models.getAvailable(PROVIDER_ID)).resolves.toStrictEqual([]);
    expect(() => h.provider.streamSimple(h.model(), normalizeContext({ messages: [] }))).toThrow(NOT_LOGGED_IN);
    expect(h.net.calls).toHaveLength(0);
  });

  it('case 2: listener login uses S256, stores credentials and closes the listener', async () => {
    const h = await loginSetup();
    const flow = createInteraction();
    const done = h.login(flow.interaction);
    await expect.poll(() => flow.events.some((event) => event.type === 'auth_url')).toStrictEqual(true);
    const url = flow.authUrl();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:51121/oauth-callback');
    expect(url.searchParams.get('scope')).toBe(SCOPES.join(' '));
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(h.listener.state.port).toBe(51_121);
    h.listener.deliver(`?code=AUTH-CODE-1&state=${url.searchParams.get('state')}`);
    const credential = await done;
    const form = new URLSearchParams(h.net.callsTo('oauth2.googleapis.com/token')[0]?.body);
    expect(form.get('code')).toBe('AUTH-CODE-1');
    expect(form.get('redirect_uri')).toBe('http://localhost:51121/oauth-callback');
    expect([form.get('client_id'), form.get('client_secret')]).toStrictEqual([CLIENT_ID, CLIENT_SECRET]);
    expect(sha256Url(form.get('code_verifier') ?? '')).toBe(url.searchParams.get('code_challenge'));
    expect(credential).toMatchObject({
      type: 'oauth',
      access: 'ya29.LOGIN-ACCESS-0003',
      projectId: 'proj-discovered',
      email: 'login@example.com',
    });
    await expect(h.credentials.read(PROVIDER_ID)).resolves.toMatchObject({ refresh: '1//LOGIN-REFRESH-0123456789' });
    expect(h.listener.state.closed).toBe(1);
  });

  it('case 2: callbacks with a wrong or missing state get 400, leave the listener open and do not end the login', async () => {
    const h = await loginSetup();
    const flow = createInteraction();
    const done = h.login(flow.interaction);
    await expect.poll(() => flow.events.some((event) => event.type === 'auth_url')).toStrictEqual(true);
    const state = flow.authUrl().searchParams.get('state') ?? '';
    const stray = [
      h.listener.deliver('?code=FORGED-CODE&state=not-the-state'),
      h.listener.deliver('?code=FORGED-CODE'),
      h.listener.deliver('?error=access_denied&state=not-the-state'),
      h.listener.deliver('?error=access_denied'),
      h.listener.deliver(`?code=FORGED-CODE&state=${state}x`),
    ];
    expect(stray).toStrictEqual([400, 400, 400, 400, 400]);
    await Promise.resolve();
    expect([h.net.calls.length, h.listener.state.closed]).toStrictEqual([0, 0]);
    expect(h.listener.deliver(`?code=AUTH-CODE-1&state=${state}`)).toBe(200);
    await expect(done).resolves.toMatchObject({ access: 'ya29.LOGIN-ACCESS-0003' });
    expect(new URLSearchParams(h.net.callsTo('oauth2.googleapis.com/token')[0]?.body).get('code')).toBe('AUTH-CODE-1');
    expect(h.listener.deliver(`?code=AUTH-CODE-2&state=${state}`)).toBe(410);
    expect(h.listener.state.closed).toBe(1);
  });

  it('case 2: a refusal carrying the right state ends the login, stores nothing and closes the listener', async () => {
    const h = await loginSetup();
    const flow = createInteraction();
    const done = h.login(flow.interaction);
    await expect.poll(() => flow.events.some((event) => event.type === 'auth_url')).toStrictEqual(true);
    const state = flow.authUrl().searchParams.get('state') ?? '';
    expect(h.listener.deliver(`?error=access_denied&state=${state}`)).toBe(400);
    await expect(done).rejects.toThrow(/sign-in was refused/u);
    await expect(h.credentials.read(PROVIDER_ID)).resolves.toBeUndefined();
    expect([h.net.calls.length, h.listener.state.closed]).toStrictEqual([0, 1]);
  });

  it('case 3: a pasted callback URL completes the login', async () => {
    const h = await loginSetup();
    const flow = createInteraction({
      answer: (url) => `http://localhost:51121/oauth-callback?code=PASTED-CODE&state=${url.searchParams.get('state')}`,
    });
    const credential = await h.login(flow.interaction);
    expect(new URLSearchParams(h.net.callsTo('oauth2.googleapis.com/token')[0]?.body).get('code')).toBe('PASTED-CODE');
    expect('access' in credential ? credential.access : undefined).toBe('ya29.LOGIN-ACCESS-0003');
    expect(flow.prompts[0]?.type).toBe('manual_code');
    expect(h.listener.state.closed).toBe(1);
  });

  it('case 3: a pasted bare code is refused', async () => {
    const h = await loginSetup();
    const flow = createInteraction({ answer: () => 'just-a-code' });
    await expect(h.login(flow.interaction)).rejects.toThrow(/full redirect URL/u);
    expect(h.listener.state.closed).toBe(1);
  });

  it('case 4: a cancelled login closes the listener and stores nothing', async () => {
    const h = await loginSetup();
    const controller = new AbortController();
    const flow = createInteraction({ signal: controller.signal });
    const done = h.login(flow.interaction);
    await expect.poll(() => flow.prompts.length).toBe(1);
    controller.abort();
    await expect(done).rejects.toThrow(/aborted|cancelled/u);
    await expect(h.credentials.read(PROVIDER_ID)).resolves.toBeUndefined();
    expect(h.net.calls).toHaveLength(0);
    expect(h.listener.state.closed).toBe(1);
  });

  it('the built-in desktop client signs in and redeems the code when no custom pair is set', async () => {
    const h = await createHarness({ config: { client: publicClient() } });
    h.net.route(TOKEN_URL, codeToken);
    h.net.route('loadCodeAssist', loadOk);
    h.net.route('userinfo', userinfoOk);
    const flow = createInteraction({
      answer: (url) => `http://localhost:51121/oauth-callback?code=C&state=${url.searchParams.get('state')}`,
    });
    await h.login(flow.interaction);
    const builtIn = publicClient();
    const form = new URLSearchParams(h.net.callsTo('oauth2.googleapis.com/token')[0]?.body);
    expect(flow.authUrl().searchParams.get('client_id')).toBe(builtIn.clientId);
    expect([form.get('client_id'), form.get('client_secret')]).toStrictEqual([builtIn.clientId, builtIn.clientSecret]);
  });

  it('a half-set custom client refuses login before opening the listener or the network', async () => {
    const { config } = buildConfig({}, { ANTIGRAVITY_CLIENT_ID: 'only-the-id' });
    const h = await createHarness({ config: { client: config.client } });
    const flow = createInteraction();
    await expect(h.login(flow.interaction)).rejects.toThrow(/ANTIGRAVITY_CLIENT_SECRET is not/u);
    expect([h.listener.state.opened, h.net.calls.length, flow.events.length]).toStrictEqual([0, 0, 0]);
    await expect(h.credentials.read(PROVIDER_ID)).resolves.toBeUndefined();
  });

  it('a half-set custom client refuses refresh without a token request', async () => {
    const h = await createHarness({ config: { client: { error: 'antigravity: half pair' } } });
    await h.seed({ expires: Date.now() - 1000 });
    const message = await h.complete(userContext());
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('half pair');
    expect(h.net.callsTo('oauth2.googleapis.com/token')).toHaveLength(0);
  });

  it('case 5: an expiring token and two parallel requests refresh once', async () => {
    const h = await createHarness();
    await h.seed({ expires: Date.now() - 1000 });
    h.net.route(TOKEN_URL, tokenOk);
    routeStream(
      h,
      () => sse([fixture('text.sse')]),
      () => sse([fixture('text.sse')]),
    );
    const [first, second] = await Promise.all([h.complete(userContext('one')), h.complete(userContext('two'))]);
    expect([first.stopReason, second.stopReason]).toStrictEqual(['stop', 'stop']);
    expect(h.net.callsTo('oauth2.googleapis.com/token')).toHaveLength(1);
    expect(h.streamCalls().map((call) => call.headers['authorization'])).toStrictEqual([
      `Bearer ${NEW_ACCESS}`,
      `Bearer ${NEW_ACCESS}`,
    ]);
    await expect(h.credentials.read(PROVIDER_ID)).resolves.toMatchObject({ access: NEW_ACCESS });
  });

  it('case 6: invalid_grant says the session expired and does not loop', async () => {
    const h = await createHarness();
    await h.seed({ expires: Date.now() - 1000 });
    h.net.route(TOKEN_URL, () => json(400, { error: 'invalid_grant', error_description: 'Token has been revoked' }));
    const message = await h.complete(userContext());
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain(SESSION_EXPIRED);
    expect(h.net.callsTo('oauth2.googleapis.com/token')).toHaveLength(1);
    expect(h.streamCalls()).toHaveLength(0);
  });

  it('case 7: with no stored project, discovery runs once and the project is reused', async () => {
    const h = await createHarness();
    await h.seed({ projectId: undefined });
    h.net.route('loadCodeAssist', loadOk);
    routeStream(h, () => sse([fixture('text.sse')]));
    await h.complete(userContext('one'));
    await h.complete(userContext('two'));
    expect(h.net.callsTo('loadCodeAssist')).toHaveLength(1);
    expect(h.streamCalls().map((call) => bodyOf(call).project)).toStrictEqual(['proj-discovered', 'proj-discovered']);
  });

  it('case 7: the project found at login is stored with the credential and needs no discovery later', async () => {
    const h = await loginSetup();
    const flow = createInteraction({
      answer: (url) => `http://localhost:51121/oauth-callback?code=C&state=${url.searchParams.get('state')}`,
    });
    await h.login(flow.interaction);
    routeStream(h, () => sse([fixture('text.sse')]));
    await h.complete(userContext());
    expect(h.net.callsTo('loadCodeAssist')).toHaveLength(1);
    expect(bodyOf(h.streamCalls()[0]).project).toBe('proj-discovered');
  });

  it('a configured project wins over discovery and the stored one', async () => {
    const h = await createHarness({ config: { projectId: 'proj-configured' } });
    await h.seed();
    routeStream(h, () => sse([fixture('text.sse')]));
    await h.complete(userContext());
    expect(bodyOf(h.streamCalls()[0]).project).toBe('proj-configured');
    expect(h.net.callsTo('loadCodeAssist')).toHaveLength(0);
    expect(h.net.callsTo(STREAM_PATH)[0]?.headers['authorization']).toBe(`Bearer ${ACCESS}`);
  });
});
