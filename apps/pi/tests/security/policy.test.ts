import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createEventBus,
  DefaultResourceLoader,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { expect, test } from 'vitest';

import permissions from '../../extensions/permissions.ts';
import sandbox from '../../extensions/sandbox/index.ts';
import { parseMode } from '../../extensions/sandbox/policy.ts';
import secretify from '../../extensions/secretify.ts';
import { sandboxQuery } from '../../lib/events.ts';
import { privatePath } from '../../lib/path.ts';
import { effectiveBash, reviewText } from '../../lib/permissions.ts';

test('grep removes private lines from the entire result, including truncation metadata', async ({
  onTestFinished,
}) => {
  const { handlers } = await load(onTestFinished);
  const text = 'sample.key:1: private-sentinel\nsample.ts:2: public-sentinel';
  const result = await handlers('tool_result')({
    toolName: 'grep',
    content: [{ type: 'text', text }],
    details: { truncation: { content: text, totalLines: 12 } },
  });
  expect(JSON.stringify(result)).not.toContain('private-sentinel');
  expect(JSON.stringify(result)).toContain('public-sentinel');
  expect(result).toMatchObject({ details: { truncation: { totalLines: 12 } } });
});

test('model policy checks the prefix without mutating the requested command', async ({
  onTestFinished,
}) => {
  const { handlers, events, ctx } = await load(onTestFinished);
  const input = { command: 'echo hello' };
  const call = () =>
    handlers('tool_call')({ toolName: 'bash', toolCallId: 'one', input }, ctx);
  expect(await call()).toMatchObject({ block: true });
  events.on(sandboxQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, ['off']);
    }
  });
  expect(await call()).toBeUndefined();
  expect(effectiveBash(input.command, 'setup')).toBe('setup\necho hello');
  await handlers('session_start')({}, ctx);
  expect(await call()).toMatchObject({
    block: true,
    reason: expect.stringContaining('Publishing Git'),
  });
  expect(input.command).toBe('echo hello');
  expect(parseMode('invalid')).toBeUndefined();
  for (const mode of ['readonly', 'workspace', 'strict', 'off']) {
    expect(parseMode(mode)).toBe(mode);
  }
});

test('SOPS config is readable while encrypted SOPS files stay private', () => {
  expect(privatePath('/repo/.sops.yaml')).toBe(false);
  expect(privatePath('/repo/secrets.sops.yaml')).toBe(true);
  expect(privatePath('/repo/.sops/key.txt')).toBe(true);
});

test('bash may read the SOPS config but not run sops on it', async ({
  onTestFinished,
}) => {
  const { handlers, events, ctx } = await load(onTestFinished);
  events.on(sandboxQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, ['off']);
    }
  });
  const call = (command: string) =>
    handlers('tool_call')(
      { toolName: 'bash', toolCallId: 'one', input: { command } },
      ctx,
    );
  expect(await call('cat .sops.yaml')).toBeUndefined();
  for (const command of [
    'sops -d .sops.yaml',
    'sops decrypt plain.yaml',
    '/usr/local/bin/sops exec-env plain.yaml env',
  ]) {
    expect(await call(command)).toMatchObject({
      block: true,
      reason: expect.stringContaining('sops can decrypt'),
    });
  }
  expect(await call('cat .sops.yaml | env sops -d /dev/stdin')).toMatchObject({
    block: true,
  });
});

test('approval text distinguishes separators from whitespace and literal escapes', () => {
  const commands = ['one two', 'one\ntwo', String.raw`one\ntwo`];
  expect(new Set(commands.map(reviewText)).size).toBe(3);
});

test('assistant history masks tool arguments and refuses changed operations', async ({
  onTestFinished,
}) => {
  const { handlers, ctx } = await load(onTestFinished);
  const input = { command: 'password=synthetic-sentinel' };
  const message = {
    role: 'assistant',
    content: [
      {
        type: 'toolCall',
        id: '1',
        name: 'bash',
        arguments: input,
        thoughtSignature: 'opaque',
      },
    ],
    errorMessage: input.command,
  };
  input.command = ['password', 'synthetic-sentinel'].join('=');
  message.errorMessage = input.command;
  const saved = await handlers('message_end')({ message });
  expect(JSON.stringify(saved)).not.toContain('synthetic-sentinel');
  expect(JSON.stringify(saved)).toContain('opaque');
  expect(JSON.stringify(saved)).toContain('Sensitive arguments withheld');
  expect(
    await handlers('tool_call')(
      { toolName: 'custom', toolCallId: '1', input },
      ctx,
    ),
  ).toMatchObject({ block: true });
});

test('failed redaction drops nested arguments and errors', async ({
  onTestFinished,
}) => {
  const { handlers } = await load(onTestFinished);
  const message = {
    role: 'toolResult',
    toolName: 'custom',
    toolCallId: '1',
    timestamp: 0,
    content: [],
    details: { invalid: () => {} },
    nestedCalls: {
      calls: [
        { arguments: { text: 'private-sentinel' }, error: 'private-sentinel' },
      ],
    },
  };
  const result = await handlers('message_end')({ message });
  expect(JSON.stringify(result)).not.toContain('private-sentinel');
  expect(result).toMatchObject({
    message: { role: 'toolResult', isError: true },
  });
});

test('unsandboxed user bash still authorizes the effective prefixed command', async ({
  onTestFinished,
}) => {
  const { handlers, ctx, events } = await load(onTestFinished, true);
  await handlers('session_start')({ reason: 'startup' }, ctx);
  let mode: unknown;
  events.emit(sandboxQuery, (value: unknown) => {
    mode = value;
  });
  expect(mode).toBe('off');
  await expect(
    handlers('user_bash')({ command: 'echo hello' }, ctx),
  ).rejects.toThrow(/Publishing Git/);
  await handlers('session_shutdown')({ reason: 'exit' }, ctx);
});

async function load(cleanup: (fn: () => void) => void, withSandbox = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'pi-policy-'));
  cleanup(() => rmSync(cwd, { force: true, recursive: true }));
  const events = createEventBus();
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir: join(cwd, 'agent'),
    eventBus: events,
    settingsManager: SettingsManager.inMemory(),
    extensionFactories: [
      permissions,
      secretify,
      ...(withSandbox ? [sandbox] : []),
    ],
  });
  await loader.reload({ resolveProjectTrust: async () => false });
  const { errors, extensions, runtime } = loader.getExtensions();
  expect(errors).toEqual([]);
  runtime.getSettings = () => ({ shellCommandPrefix: 'git push' });
  runtime.flagValues.set('sandbox', 'off');
  runtime.getAllTools = () => [];
  const ctx = {
    cwd,
    hasUI: false,
    sessionManager: { getBranch: () => [] },
    ui: { setStatus() {} },
  };
  function handlers(name: string) {
    return async (...args: Array<unknown>) => {
      for (const extension of extensions.filter((item) =>
        item.path.startsWith('<inline:'),
      )) {
        for (const handler of extension.handlers.get(name) ?? []) {
          const result = await handler(...args);
          if (result) {
            return result;
          }
        }
      }
    };
  }
  return { handlers, events, ctx };
}
