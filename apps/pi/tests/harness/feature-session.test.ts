import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFauxCore, fauxAssistantMessage } from '@earendil-works/pi-ai';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { expect, test, vi } from 'vitest';

import feature from '../../extensions/feature.ts';
import router from '../../extensions/router.ts';
import { FeatureStore } from '../../lib/feature-store.ts';

const strong = 'gpt-6.3-astra';
const cheap = 'gpt-6-luna';

// The feature context is sent as a user-role message too. The stage prompt is
// the newest user message that is not that context block.
function stagePromptOf(context: TranscriptContext): string {
  const texts = context.messages
    .filter((message) => message.role === 'user')
    .map((message) => {
      const content = message.content;
      if (typeof content === 'string') {
        return content;
      }
      return Array.isArray(content)
        ? content.map((part) => ('text' in part ? part.text : '')).join('\n')
        : '';
    });
  // Feature and plan-execution context blocks are injected as user-role text.
  const injected = /^\[(?:FEATURE #\d+|PLAN EXECUTION)\b/u;
  return texts.findLast((text) => !injected.test(text)) ?? '';
}

// Scripted replies keyed by the stage prompt the feature extension sends.
function reply(text: string): string {
  if (text.includes('Think through this idea')) {
    return '## Problem\nNo budget.\n\n## Next options\n- Check compaction';
  }
  if (text.includes('Write the specs for the accepted idea')) {
    return 'R1 The system warns at 80% of the budget.';
  }
  if (text.includes('Review the specs below')) {
    return 'R1 The system warns once at 80% of the budget.';
  }
  if (text.includes('Propose the smallest complete design')) {
    return '## Design\nA setting and a counter.\n\n## Optional follow-ups\n- Show the budget in the footer';
  }
  if (text.includes('Write the detailed plan')) {
    return '## Context\nBudget.\n\n## Steps\n1. Add the budget setting\n2. Track cost per session\n\n## Step details\n### 1. Add the budget setting\n- Files: x.ts (edit)\n\n## Definition of done\n1. Run checks.';
  }
  if (text.includes('Implement the approved plan now')) {
    return '[ACTIVE:1] Added the setting. [DONE:1]';
  }
  if (text.includes('Continue the approved plan')) {
    return '[ACTIVE:2] Tracked the cost. [DONE:2]';
  }
  if (text.includes('Verify the implementation against the specs')) {
    return '- R1: PASS\n\n## Verdict\nACCEPT';
  }
  return 'ok';
}

// The answer a user gives at each feature menu in the example flow.
function answer(title: string, options: Array<string>): string | undefined {
  const wanted: Array<[RegExp, string]> = [
    [/^Idea ready/u, 'Accept idea'],
    [/^Specs ready/u, 'Accept specs'],
    [/^Spec review ready/u, 'Accept specs'],
    [/^Proposal ready/u, 'Accept proposal'],
    [/^Plan ready/u, 'Implement here'],
    [/^Verify ready/u, 'Accept verdict'],
    [/^Follow-ups ready/u, 'Finish feature'],
  ];
  const label = wanted.find(([pattern]) => pattern.test(title))?.[1];
  return label ? options.find((option) => option.startsWith(label)) : undefined;
}

test('runs the example flow in a real Pi session, strong model for planning and cheap model for implementation', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'pi-feature-session-'));
  vi.stubEnv('XDG_DATA_HOME', join(cwd, 'data'));
  vi.stubEnv('PI_CODING_AGENT_DIR', join(cwd, 'agent'));
  vi.stubEnv('PI_TELEMETRY_STORE', '0');
  const served: Array<{ model: string; prompt: string }> = [];
  const menus: Array<string> = [];
  const statuses: Array<string> = [];
  const errors: Array<string> = [];
  try {
    const agentDir = join(cwd, 'agent');
    const settingsManager = SettingsManager.inMemory({ cacheWarming: 'off' });
    const faux = createFauxCore({
      api: 'faux-openai',
      provider: 'openai',
      models: [{ id: strong }, { id: cheap }],
    });
    faux.setResponses(
      Array.from({ length: 40 }, () => (context, _options, _state, model) => {
        const prompt = stagePromptOf(context);
        served.push({ model: model.id, prompt: prompt.slice(0, 80) });
        return fauxAssistantMessage(reply(prompt));
      }),
    );
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager,
      extensionFactories: [
        (pi) => {
          pi.registerProvider('openai', {
            api: 'faux-openai',
            baseUrl: 'http://127.0.0.1:9',
            streamSimple: faux.streamSimple,
            models: [strong, cheap].map((id) => ({
              id,
              name: id,
              reasoning: false,
              input: ['text'],
              contextWindow: 100_000,
              maxTokens: 4000,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            })),
          });
        },
        router,
        feature,
      ],
    });
    await resourceLoader.reload({ resolveProjectTrust: async () => false });
    expect(resourceLoader.getExtensions().errors).toEqual([]);
    const modelRuntime = await ModelRuntime.create({
      authPath: join(agentDir, 'auth.json'),
      modelsPath: null,
      modelsStorePath: join(agentDir, 'models-cache.json'),
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    // An in-memory key for the test provider; nothing is written to disk and
    // the faux stream never sends it anywhere.
    await modelRuntime.setRuntimeApiKey('openai', 'test-only');
    const { session } = await createAgentSession({
      cwd,
      agentDir,
      modelRuntime,
      resourceLoader,
      sessionManager: SessionManager.inMemory(cwd),
      settingsManager,
      noTools: 'all',
    });
    const ui = {
      select: async (title: string, options: Array<string>) => {
        menus.push(title);
        return answer(title, options);
      },
      setStatus: (key: string, text: string | undefined) => {
        if (key === 'feature' && text) {
          statuses.push(text);
        }
      },
      setWidget: () => undefined,
      notify: (message: string, level: string) => {
        if (level === 'error') {
          errors.push(message);
        }
      },
      input: async () => undefined,
    };
    try {
      await session.bindExtensions({
        mode: 'rpc',
        // The fake UI implements only the methods the feature flow calls.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        uiContext: ui as never,
        onError: (error) => errors.push(String(error.error)),
      });
      const auto = modelRuntime.getModel('router', 'auto');
      expect(auto).toBeDefined();
      if (auto) {
        await session.setModel(auto);
      }

      await session.prompt('/feature Add a token budget');
      const store = new FeatureStore(
        join(cwd, 'data', 'pi', 'features.sqlite'),
      );
      try {
        // The feature starts each next stage from agent_settled, so keep
        // waiting for the session to go idle until the feature is done.
        const deadline = Date.now() + 90_000;
        while (
          Date.now() < deadline &&
          store.list(cwd, { archived: true })[0]?.status !== 'done'
        ) {
          await session.waitForIdle();
          await new Promise((resolve) => {
            setTimeout(resolve, 25);
          });
        }
        const failedTurns = session.messages.filter(
          (message) =>
            message.role === 'assistant' &&
            (message as { stopReason?: string }).stopReason === 'error',
        );
        expect(failedTurns).toEqual([]);
        expect(errors).toEqual([]);
        const [done] = store.list(cwd, { archived: true });
        expect(done?.status).toBe('done');
        expect(store.steps(done?.id ?? 0).map((step) => step.status)).toEqual([
          'done',
          'done',
        ]);
        for (const kind of ['idea', 'specs', 'proposal', 'plan', 'verify']) {
          expect(store.latestArtifact(done?.id ?? 0, kind)).toBeDefined();
        }
      } finally {
        store.close();
      }

      // Planning stages share one read-only preamble, so the sequence of
      // models is asserted in call order: five planning calls on the strong
      // model, two implementation calls on the cheap one, then verify.
      expect(served.map(({ model }) => model)).toEqual([
        strong,
        strong,
        strong,
        strong,
        strong,
        cheap,
        cheap,
        strong,
      ]);
      expect(menus).toEqual(
        expect.arrayContaining([
          'Idea ready. What next?',
          'Plan ready. What next?',
          'Verify ready. What next?',
          'Follow-ups ready. What next?',
        ]),
      );
      expect(statuses).toEqual(
        expect.arrayContaining([
          'Feature #1 · Idea · read-only',
          'Feature #1 · implement 1/2',
        ]),
      );
    } finally {
      session.dispose();
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 120_000);
