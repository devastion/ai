import { describe, expect, it } from 'vitest';

import { PROVIDER_ID } from '../src/meta.ts';
import { fixture, json, sse } from './fake-net.ts';
import { ACCESS, createHarness, routeStream, userContext } from './fake-pi.ts';

function lastNotification(h: Awaited<ReturnType<typeof createHarness>>): string {
  return h.notifications.at(-1)?.message ?? '';
}

describe('/antigravity command', () => {
  it('status when logged out names the login command and no token', async () => {
    const h = await createHarness();
    await h.command('status');
    const text = lastNotification(h);
    expect(text).toContain('not logged in; run /login antigravity');
    expect(text).toContain('ToS block: off');
    expect(text).toContain('Base URL: https://cloudcode-pa.googleapis.com');
    expect(text).toContain('Catalog: 7 models, never fetched (built-in list)');
  });

  it('status when logged in shows e-mail, project, expiry, override and ToS state, never the token', async () => {
    const h = await createHarness({ config: { runtimeModel: 'gemini-override-1' } });
    await h.seed();
    await h.command('');
    const text = lastNotification(h);
    expect(text).toContain('Login: user@example.com');
    expect(text).toContain('Project: proj-1');
    expect(text).toContain('Token expires: 20');
    expect(text).toContain('Runtime model override: gemini-override-1');
    expect(text).not.toContain(ACCESS);
  });

  it('status shows the ToS block after a rejection', async () => {
    const h = await createHarness();
    await h.seed();
    routeStream(h, () => json(403, { error: { message: 'x', details: [{ reason: 'TOS_VIOLATION' }] } }));
    await h.complete(userContext());
    await h.command('status');
    expect(lastNotification(h)).toContain('ToS block: ON');
  });

  it('refresh fetches the model list and reports the count', async () => {
    const h = await createHarness();
    await h.seed();
    h.net.route('fetchAvailableModels', () => json(200, { models: { 'gemini-x': {} } }));
    await h.command('refresh');
    expect(lastNotification(h)).toContain(`${PROVIDER_ID}: model list refreshed (8 models)`);
  });

  it('refresh reports a failure as an error notification', async () => {
    const h = await createHarness();
    await h.seed();
    h.net.route('fetchAvailableModels', () => json(500, { error: { message: 'down' } }));
    await h.command('refresh');
    expect(h.notifications.at(-1)).toMatchObject({ type: 'error' });
    expect(lastNotification(h)).toContain('refresh failed');
  });

  it('an unknown subcommand shows the usage as a warning', async () => {
    const h = await createHarness();
    await h.command('bogus');
    expect(h.notifications.at(-1)).toStrictEqual({ message: 'Usage: /antigravity [status|refresh]', type: 'warning' });
  });

  it('completes the subcommands', async () => {
    const h = await createHarness();
    const items = (await h.core.completions(PROVIDER_ID, '')) as Array<{ value: string }>;
    expect(items.map((item) => item.value)).toStrictEqual(['status', 'refresh']);
  });

  it('session_start shows the config warnings', async () => {
    const h = await createHarness({ warnings: ['antigravity: "clientId" refers to an unset environment variable'] });
    await h.core.emit('session_start', {}, h.ctx);
    expect(h.notifications).toStrictEqual([
      { message: 'antigravity: "clientId" refers to an unset environment variable', type: 'warning' },
    ]);
    expect(fixture('text.sse')).toContain('data:');
    expect(sse([])).toBeInstanceOf(Response);
  });
});
