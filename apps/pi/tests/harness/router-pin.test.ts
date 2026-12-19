import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

import router from '../../extensions/router.ts';
import { routerReviewPhase } from '../../lib/events.ts';

let directory: string;
let previous: string | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'router-pin-'));
  previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = directory;
});

afterEach(() => {
  if (previous === undefined) {
    delete process.env.PI_CODING_AGENT_DIR;
  } else {
    process.env.PI_CODING_AGENT_DIR = previous;
  }
  rmSync(directory, { recursive: true, force: true });
});

type CommandHandler = (args: string, ctx: unknown) => Promise<void> | void;

interface Route {
  route: (request: unknown, ctx: unknown) => { model: { id: string } };
}

// Loads the real router extension against a fake Pi API and returns a driver
// that sends phase requests and asks which model a user prompt routes to.
function loadRouter(modelId: 'auto' | 'review') {
  const branch: Array<{ type: string; customType?: string; data?: unknown }> =
    [];
  const handlers = new Map<
    string,
    Array<(...args: Array<unknown>) => unknown>
  >();
  const models = new Map<string, Route>();
  const commands = new Map<string, CommandHandler>();
  const notices: Array<string> = [];
  const on = (name: string, handler: (...args: Array<unknown>) => unknown) => {
    handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    return () => {};
  };
  const pi = {
    on,
    events: {
      on,
      emit(name: string, data: unknown) {
        for (const handler of handlers.get(name) ?? []) {
          handler(data);
        }
      },
    },
    registerCommand(name: string, options: { handler: CommandHandler }) {
      commands.set(name, options.handler);
    },
    registerVirtualModel(definition: { id: string } & Route) {
      models.set(definition.id, definition);
    },
    appendEntry(customType: string, data: unknown) {
      branch.push({ type: 'custom', customType, data });
    },
    getAllTools: () => [],
    getActiveTools: () => [],
    setActiveTools() {},
  };
  const ctx = {
    model: { provider: 'router', id: modelId },
    hasUI: true,
    mode: 'rpc',
    ui: { notify: (message: string) => notices.push(message) },
    sessionManager: { getBranch: () => branch },
    modelRegistry: {
      find: (provider: string, id: string) => ({ provider, id }),
      hasConfiguredAuth: () => true,
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  router(pi as never);
  for (const handler of handlers.get('session_start') ?? []) {
    handler({}, ctx);
  }
  return {
    send: (phase: 'plan' | 'implement' | 'release') =>
      pi.events.emit(routerReviewPhase, { phase }),
    status: async () => {
      await commands.get('router')?.('status', ctx);
      return notices.at(-1) ?? '';
    },
    route: (text: string) =>
      models.get(modelId)?.route(
        {
          reason: 'user',
          messages: [{ role: 'user', content: text }],
          thinkingLevel: 'low',
        },
        ctx,
      ).model.id,
  };
}

// openai is the default provider: planning gpt-6.3-astra (auto) or
// gpt-6.2-sol (review); implementation gpt-6-luna for both.
test('a phase pin routes router/auto until it is released', () => {
  const router = loadRouter('auto');
  router.send('implement');
  expect(router.route('Implement the approved plan now')).toBe('gpt-6-luna');

  router.send('release');
  expect(router.route('Fix the router and add tests')).toBe('gpt-6.3-astra');

  router.send('plan');
  expect(router.route('What does this setting do?')).toBe('gpt-6.3-astra');
});

test('/router status names the feature pin and its target model', async () => {
  const router = loadRouter('auto');
  router.send('implement');
  expect(await router.status()).toContain(
    'phase: implementation (pinned by /feature)',
  );
  expect(await router.status()).toContain('target: openai/gpt-6-luna');
});

test('release under router/review unlocks the implementation model and tools', () => {
  const router = loadRouter('review');
  expect(router.route('Start')).toBe('gpt-6.2-sol');

  router.send('implement');
  expect(router.route('Implement the approved plan now')).toBe('gpt-6-luna');

  router.send('plan');
  expect(router.route('Refine the plan')).toBe('gpt-6.2-sol');

  router.send('release');
  expect(router.route('Mark the feature done')).toBe('gpt-6-luna');
});
