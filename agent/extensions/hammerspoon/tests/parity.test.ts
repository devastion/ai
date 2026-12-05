import { deferred } from '@devastion/pi-lib/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readConfig } from '../src/config.ts';
import { never, silence, startBridgeServer, tempConfig, TOKEN } from './bridge-server.ts';
import type { BridgeServer, TempConfig } from './bridge-server.ts';
import { assistantEntry, assistantMessage, createFakePi } from './fake-pi.ts';
import type { FakePi, SetupOptions } from './fake-pi.ts';

const SESSION_ID = '7f48b72628e370cf';

type EventBody = { sessionId: string; type: string; ts: string; data?: Record<string, unknown> };

async function titled(pi: FakePi, count: number): Promise<void> {
  await vi.waitFor(() => {
    expect(pi.titles).toHaveLength(count);
  });
}

describe('feature parity with hs-bridge', () => {
  let server: BridgeServer;
  let file: TempConfig;
  let fakes: FakePi[] = [];
  let warnings: ReturnType<typeof vi.spyOn>;
  let errors: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    errors = vi.spyOn(console, 'error').mockImplementation(silence);
    warnings = vi.spyOn(console, 'warn').mockImplementation(silence);
    server = await startBridgeServer();
    file = await tempConfig({ port: server.port, token: TOKEN });
  });

  afterEach(async () => {
    await Promise.all(
      fakes.map(async (fake) => {
        await fake.emit('session_shutdown', { reason: 'quit' });
      }),
    );
    fakes = [];
    await server.close();
    await file.remove();
    vi.restoreAllMocks();
  });

  function start(options: Partial<SetupOptions> = {}): FakePi {
    const fake = createFakePi({ loadConfig: () => readConfig(file.path), ...options });
    fakes.push(fake);
    return fake;
  }

  function events(): EventBody[] {
    return server.requests
      .filter((request) => request.url === '/v1/events')
      .map((request) => JSON.parse(request.body) as EventBody);
  }

  async function registered(): Promise<void> {
    await server.waitFor((request) => request.url.startsWith('/v1/inbox'));
  }

  describe('registration', () => {
    it('posts the session with the source fields, limits and key order', async () => {
      const pi = start({ sessionName: 'n'.repeat(250), context: { model: { provider: 'p', id: 'm' } } });
      await pi.emit('session_start', { reason: 'startup' });
      const request = await server.waitFor((item) => item.url === '/v1/sessions');
      const body = JSON.parse(request.body) as Record<string, unknown>;

      expect(Object.keys(body)).toStrictEqual(['sessionId', 'cwd', 'pid', 'titleTag', 'startedAt', 'name', 'model']);

      const { startedAt, ...rest } = body;

      expect(rest).toStrictEqual({
        sessionId: SESSION_ID,
        cwd: '/work/project',
        pid: process.pid,
        titleTag: SESSION_ID.slice(0, 4),
        name: 'n'.repeat(200),
        model: 'p/m',
      });
      expect(startedAt).toStrictEqual(new Date(String(startedAt)).toISOString());
      expect(pi.core.getSession()?.sessionId).toStrictEqual(SESSION_ID);
    });

    it('uses a random id for an in-memory session and omits an empty name and model', async () => {
      const pi = start({ sessionName: undefined, context: { sessionFile: undefined, model: undefined } });
      await pi.emit('session_start', { reason: 'startup' });
      const request = await server.waitFor((item) => item.url === '/v1/sessions');
      const body = JSON.parse(request.body) as Record<string, unknown>;

      expect(Object.keys(body)).toStrictEqual(['sessionId', 'cwd', 'pid', 'titleTag', 'startedAt']);
      expect(body['sessionId']).toMatch(/^[0-9a-f]{32}$/u);
      expect(body['titleTag']).toStrictEqual(String(body['sessionId']).slice(0, 4));
    });
  });

  describe('events', () => {
    it('holds events until registration, then sends them one at a time in order', async () => {
      const registration = deferred<{ status: number }>();
      const firstEvent = deferred<{ status: number }>();
      server.route('POST /v1/sessions', () => registration.promise);
      let eventCount = 0;
      server.route('POST /v1/events', () => {
        eventCount += 1;
        return eventCount === 1 ? firstEvent.promise : { status: 202 };
      });
      await file.write({ port: server.port, token: TOKEN, features: { beacon: false, titlemap: false } });
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await pi.emit('agent_start');
      await pi.emit('agent_settled', { aborted: false });
      await server.waitFor((item) => item.url === '/v1/sessions');

      expect(events()).toStrictEqual([]);

      registration.resolve({ status: 200 });
      await server.waitFor((item) => item.url === '/v1/events');
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });

      expect(events()).toHaveLength(1);

      firstEvent.resolve({ status: 202 });
      await vi.waitFor(() => {
        expect(events()).toHaveLength(2);
      });

      expect(events().map((event) => event.type)).toStrictEqual(['agent_start', 'agent_end']);
      expect(events()[1]?.data?.['notify']).toStrictEqual(false);
      expect(pi.titles).toStrictEqual([]);
    });

    it('sends every run event with the source payloads', async () => {
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await registered();
      await pi.emit('agent_start');
      await pi.emit('tool_execution_start', { toolName: 't'.repeat(250) });
      await pi.emit('tool_execution_end', { toolName: 'read' });
      await pi.emit('turn_end');
      await pi.emit('message_end', assistantMessage(`  hello\n\n  world ${'x'.repeat(200)}`));
      await pi.emit('message_end', { message: { role: 'user', content: [{ type: 'text', text: 'ignored' }] } });
      await pi.emit('agent_settled', { aborted: false });
      await vi.waitFor(() => {
        expect(events()).toHaveLength(5);
      });
      const sent = events();
      const end = sent.at(-1)?.data ?? {};
      const { durationMs, ...endData } = end;

      expect(typeof durationMs).toStrictEqual('number');
      expect(endData).toStrictEqual({
        error: null,
        summary: ` hello world ${'x'.repeat(200)}`.slice(0, 140),
        notify: true,
      });
      expect(sent.slice(0, -1).map((event) => [event.sessionId, event.type, event.data])).toStrictEqual([
        [SESSION_ID, 'agent_start', undefined],
        [SESSION_ID, 'tool_execution_start', { toolName: 't'.repeat(200) }],
        [SESSION_ID, 'tool_execution_end', { toolName: 'read' }],
        [SESSION_ID, 'turn_end', undefined],
      ]);
      expect(sent.at(-1)?.type).toStrictEqual('agent_end');
    });

    it('reports Aborted, the error message or Agent failed in agent_end', async () => {
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await registered();
      await pi.emit('agent_settled', { aborted: true });
      pi.branch.push(assistantEntry('x', 'error', 'e'.repeat(250)));
      await pi.emit('agent_settled', { aborted: false });
      pi.branch.push(assistantEntry('x', 'error'));
      await pi.emit('agent_settled', { aborted: false });
      await vi.waitFor(() => {
        expect(events()).toHaveLength(3);
      });

      expect(events().map((event) => event.data?.['error'])).toStrictEqual([
        'Aborted',
        'e'.repeat(200),
        'Agent failed',
      ]);
    });

    it('keeps the newest 100 queued events and warns on overflow', async () => {
      server.route('POST /v1/sessions', never);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      for (let index = 0; index < 101; index += 1) {
        await pi.emit('turn_end');
      }

      expect(warnings).toHaveBeenCalledExactlyOnceWith('[hs-bridge] event queue overflow');
    });
  });

  describe('inbox commands', () => {
    it('runs a registered handler with the payload and warns about unknown commands', async () => {
      let polls = 0;
      server.route('GET /v1/inbox', () => {
        polls += 1;
        if (polls === 1) {
          return {
            status: 200,
            body: JSON.stringify([
              { id: '1', type: 'focus', payload: { a: 1 } },
              { id: '2', type: 'nope' },
            ]),
          };
        }
        return never();
      });
      const pi = start();
      const handler = vi.fn<(payload: unknown) => void>();
      pi.core.registerCommandHandler('focus', handler);
      await pi.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(handler).toHaveBeenCalledWith({ a: 1 });
      });

      expect(warnings).toHaveBeenCalledWith('[hs-bridge] unknown command');
    });

    it('logs a failing handler and treats a non-array inbox as an outage', async () => {
      let polls = 0;
      server.route('GET /v1/inbox', () => {
        polls += 1;
        if (polls === 1) {
          return { status: 200, body: JSON.stringify([{ id: '1', type: 'boom' }]) };
        }
        if (polls === 2) {
          return { status: 200, body: '{}' };
        }
        return never();
      });
      const pi = start();
      pi.core.registerCommandHandler('boom', () => {
        throw new Error('handler broke');
      });
      await pi.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(errors).toHaveBeenCalledWith('[hs-bridge] command failed:', expect.any(Error));
        expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'invalid inbox response');
      });
    });
  });

  describe('title map', () => {
    it('shows the directory, the run glyph and the tag, and resets to pi on shutdown', async () => {
      const pi = start({ context: { cwd: `/work/${'d'.repeat(40)}` } });
      await pi.emit('session_start', { reason: 'startup' });
      await titled(pi, 1);
      await pi.emit('agent_start');
      await titled(pi, 2);
      pi.branch.push(assistantEntry('x', 'error'));
      await pi.emit('agent_settled', { aborted: false });
      await titled(pi, 3);
      await pi.emit('session_shutdown', { reason: 'quit' });
      const tag = SESSION_ID.slice(0, 4);
      const dir = 'd'.repeat(32);

      expect(pi.titles).toStrictEqual([`π ${dir} ○ ‹${tag}›`, `π ${dir} ● ‹${tag}›`, `π ${dir} ✗ ‹${tag}›`, 'pi']);
    });

    it('writes at most one title per 250 ms, keeping the latest', async () => {
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await titled(pi, 1);
      await pi.emit('agent_start');
      await pi.emit('agent_settled', { aborted: false });

      expect(pi.titles).toHaveLength(1);

      await titled(pi, 2);

      expect(pi.titles[1]).toContain(' ✓ ');
    });

    it('writes nothing when the feature is off or there is no UI', async () => {
      await file.write({ port: server.port, token: TOKEN, features: { titlemap: false } });
      const off = start();
      const headless = start({
        loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }),
        context: { hasUI: false, sessionFile: '/sessions/two.jsonl' },
      });
      await off.emit('session_start', { reason: 'startup' });
      await headless.emit('session_start', { reason: 'startup' });
      await off.emit('agent_start');
      await headless.emit('agent_start');
      await server.waitFor((item) => item.url === '/v1/events');
      await off.emit('session_shutdown', { reason: 'quit' });

      expect([off.titles, headless.titles]).toStrictEqual([[], []]);
    });
  });
});
