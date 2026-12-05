import { parseSshStatus } from '@devastion/pi-lib';
import { describe, expect, it } from 'vitest';

import { parseConfig } from '../src/config.ts';
import { createSshExtension } from '../src/index.ts';
import { statusPayload } from '../src/status.ts';
import { createContext, createFakePi, createFakeUi } from './fake-pi.ts';
import type { FakeContext, FakePi } from './fake-pi.ts';
import { createFakeSpawn } from './fake-ssh.ts';

// Raw wire names, not the shared constants: these tests pin what consumers send and hear.
const STATUS = 'ssh/status/v1';
const REQUEST = 'ssh/status/request/v1';

function setup(): { pi: FakePi; ctx: FakeContext } {
  const { spawn } = createFakeSpawn(() => ({}));
  const pi = createFakePi();
  createSshExtension({
    spawn,
    controlDir: () => '/tmp/pi-ssh-test',
    loadConfig: () => Promise.resolve(parseConfig({}, 'ssh.json')),
    readHosts: () => Promise.resolve([]),
  })(pi.api);
  return { pi, ctx: createContext(createFakeUi(), { hasUI: false }) };
}

describe('ssh status producer', () => {
  it('answers a request inline, before emit returns, whatever the request payload', () => {
    const { pi } = setup();
    const answers: unknown[] = [];
    pi.api.events.on(STATUS, (payload) => {
      answers.push(payload);
    });
    for (const payload of [{}, undefined, 'x']) {
      pi.api.events.emit(REQUEST, payload);
      answers.push('returned');
    }

    expect(answers).toStrictEqual([
      { active: null },
      'returned',
      { active: null },
      'returned',
      { active: null },
      'returned',
    ]);
  });

  it('stops answering after session shutdown', async () => {
    const { pi, ctx } = setup();
    await pi.emit('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await pi.emit('session_shutdown', { type: 'session_shutdown' }, ctx);
    const before = pi.published.length;
    pi.api.events.emit(REQUEST, {});

    expect(pi.published).toHaveLength(before);
  });

  it('publishes payloads that the shared parser reads', () => {
    const state = { host: 'me@devbox', path: '/srv/app', os: 'Linux', tools: [], since: 1 };

    expect(parseSshStatus(statusPayload(state))).toStrictEqual({ active: true, path: '/srv/app' });
    // oxlint-disable-next-line unicorn/no-useless-undefined -- the parameter is required; undefined means local
    expect(parseSshStatus(statusPayload(undefined))).toStrictEqual({ active: false });
  });
});
